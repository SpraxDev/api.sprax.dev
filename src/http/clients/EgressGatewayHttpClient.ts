import { FullRequestOptions, HttpClientEvents, HttpRequest, HttpResponse } from '@spraxdev/node-commons/http';
import { inject, singleton } from 'tsyringe';
import * as Undici from 'undici';
import type { AppCommand } from '../../cli/CliArgumentProvider.js';
import AppConfiguration, { EgressMode } from '../../config/AppConfiguration.js';
import { ContainerTokens } from '../../constants.js';
import Metrics from '../../metrics/Metrics.js';
import SentrySdk from '../../util/SentrySdk.js';
import ResolvedToNonUnicastIpError from '../dns/errors/ResolvedToNonUnicastIpError.js';
import EgressGatewayError from './errors/EgressGatewayError.js';
import EgressGatewayUnreachableError from './errors/EgressGatewayUnreachableError.js';
import SimpleHttpClient from './SimpleHttpClient.js';

type EgressIdentity = { client: string, priority: 'interactive' | 'background' };

@singleton()
export default class EgressGatewayHttpClient extends SimpleHttpClient {
  private static readonly IDENTITY_BY_COMMAND: Record<AppCommand, EgressIdentity> = {
    'web': { client: 'spraxapi-web', priority: 'interactive' },
    'queue-worker': { client: 'spraxapi-queue-worker', priority: 'background' },
    'cli': { client: 'spraxapi-cli', priority: 'background' },
  };
  private static readonly MAX_RESPONSE_SIZE_BYTES = 20 * 1024 * 1024;
  private static readonly UNREACHABLE_ERROR_CODES = new Set([
    'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
  ]);

  private readonly gatewayUrl: string;
  private readonly identity: EgressIdentity;
  private readonly gatewayAgent: Undici.Agent;

  constructor(
    appConfiguration: AppConfiguration,
    @inject(ContainerTokens.APP_COMMAND) appCommand: AppCommand,
    metrics: Metrics,
  ) {
    super(metrics);

    this.gatewayUrl = appConfiguration.config.egressGatewayUrl;
    this.identity = EgressGatewayHttpClient.IDENTITY_BY_COMMAND[appCommand];
    this.gatewayAgent = new Undici.Agent({
      headersTimeout: 35_000,
      bodyTimeout: 35_000,
      keepAliveTimeout: 60_000,
      maxResponseSize: EgressGatewayHttpClient.MAX_RESPONSE_SIZE_BYTES,
      allowH2: false,
    });
  }

  protected get egress(): EgressMode {
    return 'gateway';
  }

  protected async request(request: HttpRequest): Promise<HttpResponse> {
    await this.emitEvent(new HttpClientEvents.PreRequestEvent(request));

    let response: Undici.Dispatcher.ResponseData;
    try {
      response = await Undici.request(this.buildTargetUrl(request), {
        dispatcher: this.gatewayAgent,
        method: request.options.method,
        body: request.options.body,
        headers: this.buildHeaders(request),
      });
    } catch (err: any) {
      if (this.isUnreachable(err)) {
        SentrySdk.logAndCaptureWarning(`Egress gateway unreachable while requesting '${request.url}': ${err.message}`, { err });
        throw new EgressGatewayUnreachableError(err.message, err);
      }
      throw err;
    }

    if (response.headers['x-egress-error'] != null) {
      await this.throwForGatewayError(response, request);
    }

    const httpResponse = await HttpResponse.fromUndiciResponse(response);
    await this.emitEvent(new HttpClientEvents.PostRequestEvent(request, httpResponse));
    return httpResponse;
  }

  protected logRequest(request: HttpRequest): void {
    console.debug(`[EgressGatewayHttpClient] >> ${request.options.method} ${request.url} (priority=${this.identity.priority})`);
  }

  protected logResponse(request: HttpRequest, response: HttpResponse): void {
    console.debug(`[EgressGatewayHttpClient] << Status ${response.statusCode} with ${response.body.length} bytes (route=${response.getHeader('x-egress-route')}, attempts=${response.getHeader('x-egress-attempts')})`);
  }

  private buildTargetUrl(request: HttpRequest): URL {
    const origin = new URL(request.url);
    const target = new URL(this.gatewayUrl);
    target.pathname = origin.pathname;
    target.search = origin.search;
    for (const [key, value] of Object.entries(request.options.query ?? {})) {
      target.searchParams.append(key, String(value));
    }
    return target;
  }

  private buildHeaders(request: HttpRequest): Map<string, string | string[]> {
    const origin = new URL(request.url);
    const headers = this.mergeGatewayHeaders(request.options.headers);
    headers.set('x-egress-origin', `${origin.protocol}//${origin.host}`);
    headers.set('x-egress-client', this.identity.client);
    headers.set('x-egress-priority', this.identity.priority);
    return headers;
  }

  private mergeGatewayHeaders(headers?: FullRequestOptions['headers']): Map<string, string | string[]> {
    const mergedHeaders = new Map<string, string | string[]>();
    mergedHeaders.set('user-agent', this.userAgent);
    mergedHeaders.set('accept', 'application/json');

    for (const [key, value] of Object.entries(headers ?? {})) {
      mergedHeaders.set(key.toLowerCase(), value);
    }
    return mergedHeaders;
  }

  private isUnreachable(err: unknown): boolean {
    const code = (err as { code?: unknown })?.code;
    return typeof code === 'string' && EgressGatewayHttpClient.UNREACHABLE_ERROR_CODES.has(code);
  }

  private async throwForGatewayError(response: Undici.Dispatcher.ResponseData, request: HttpRequest): Promise<never> {
    const code = String(response.headers['x-egress-error']);
    const bodyText = await response.body.text();
    if (code === 'forbidden-target') {
      throw new ResolvedToNonUnicastIpError('forbidden by egress gateway');
    }

    const route = this.headerValue(response, 'x-egress-route');
    const attempts = this.parseAttempts(this.headerValue(response, 'x-egress-attempts'));
    SentrySdk.logAndCaptureWarning(`Egress gateway answered ${code} (${response.statusCode}) for '${request.url}'`, { code, statusCode: response.statusCode, route, attempts, bodyText });
    throw new EgressGatewayError(code, response.statusCode, bodyText, route, attempts);
  }

  private headerValue(response: Undici.Dispatcher.ResponseData, name: string): string | null {
    const value = response.headers[name];
    if (Array.isArray(value)) {
      return value[0] ?? null;
    }
    return value ?? null;
  }

  private parseAttempts(header: string | null): number | null {
    if (header == null) {
      return null;
    }
    const attempts = Number.parseInt(header, 10);
    return Number.isNaN(attempts) ? null : attempts;
  }
}
