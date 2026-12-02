import {
  GetRequestOptions,
  HttpClient,
  HttpRequest,
  HttpResponse,
  PostRequestOptions,
} from '@spraxdev/node-commons/http';
import { singleton } from 'tsyringe';
import { Dispatcher } from 'undici';
import AppConfiguration from '../../config/AppConfiguration.js';
import SentrySdk from '../../util/SentrySdk.js';
import EgressGatewayHttpClient from './EgressGatewayHttpClient.js';
import EgressGatewayUnreachableError from './errors/EgressGatewayUnreachableError.js';
import SimpleHttpClient from './SimpleHttpClient.js';

@singleton()
export default class AutoProxiedHttpClient extends HttpClient {
  private static readonly DIRECT_FAILOVER_HOSTS = [
    'api.minecraftservices.com',
    'sessionserver.mojang.com',
    'textures.minecraft.net',

    'mcproxy.dev',
    'crafthead.net',

    'dl.labymod.net',
    'items.labymod.net', // dl.labymod.net redirects here
    's.optifine.net',
  ];

  constructor(
    private readonly appConfiguration: AppConfiguration,
    private readonly simpleHttpClient: SimpleHttpClient,
    private readonly egressGatewayHttpClient: EgressGatewayHttpClient,
  ) {
    super();
  }

  get(url: string, options?: GetRequestOptions): Promise<HttpResponse> {
    return this.send(url, (client) => client.get(url, options));
  }

  post(url: string, options?: PostRequestOptions): Promise<HttpResponse> {
    return this.send(url, (client) => client.post(url, options));
  }

  protected async request(_request: HttpRequest): Promise<HttpResponse> {
    throw new Error('This method should never be called on this class');
  }

  protected selectDispatcher(): Dispatcher {
    throw new Error('This method should never be called on this class');
  }

  addEventListener(): void {
    throw new Error('This method should never be called on this class');
  }

  private async send(url: string, perform: (client: HttpClient) => Promise<HttpResponse>): Promise<HttpResponse> {
    if (this.appConfiguration.config.egressMode === 'direct') {
      return perform(this.simpleHttpClient);
    }

    try {
      return await perform(this.egressGatewayHttpClient);
    } catch (err: any) {
      if (!this.mayFailOverToDirect(err, url)) {
        throw err;
      }

      SentrySdk.logAndCaptureWarning(`Egress gateway unreachable, fetching '${url}' directly: ${err.message}`, { err });
      return perform(this.simpleHttpClient);
    }
  }

  private mayFailOverToDirect(err: unknown, url: string): boolean {
    return err instanceof EgressGatewayUnreachableError
      && this.appConfiguration.config.egressDirectFailover
      && AutoProxiedHttpClient.DIRECT_FAILOVER_HOSTS.includes(new URL(url).hostname);
  }
}
