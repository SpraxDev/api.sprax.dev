import Http from 'node:http';
import type Net from 'node:net';
import Stream from 'node:stream';
import * as Undici from 'undici';
import { vitest } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import type { AppCommand } from '../../../../src/cli/CliArgumentProvider.js';
import AppConfiguration from '../../../../src/config/AppConfiguration.js';
import EgressGatewayHttpClient from '../../../../src/http/clients/EgressGatewayHttpClient.js';
import EgressGatewayError from '../../../../src/http/clients/errors/EgressGatewayError.js';
import EgressGatewayUnreachableError from '../../../../src/http/clients/errors/EgressGatewayUnreachableError.js';
import SimpleHttpClient from '../../../../src/http/clients/SimpleHttpClient.js';
import ResolvedToNonUnicastIpError from '../../../../src/http/dns/errors/ResolvedToNonUnicastIpError.js';
import Metrics from '../../../../src/metrics/Metrics.js';
import SentrySdk from '../../../../src/util/SentrySdk.js';
import { createStrictDeepMock } from '../../../test-helpers.js';

describe(EgressGatewayHttpClient, () => {
  let appConfiguration: DeepMockProxy<AppConfiguration>;
  let metrics: Metrics;
  let mockAgent: Undici.MockAgent;
  let gateway: Undici.Interceptable;
  let httpClient: EgressGatewayHttpClient;

  function createClient(command: AppCommand): EgressGatewayHttpClient {
    const client = new EgressGatewayHttpClient(appConfiguration, command, metrics);
    (client as any).gatewayAgent = mockAgent;
    return client;
  }

  beforeEach(() => {
    (SimpleHttpClient as any).DEBUG_LOGGING = false;
    vitest.spyOn(SentrySdk, 'logAndCaptureWarning').mockReturnValue(undefined);

    appConfiguration = createStrictDeepMock<AppConfiguration>({
      config: {
        egressMode: 'gateway',
        egressGatewayUrl: 'http://127.0.0.1:8075',
        egressDirectFailover: false,
      },
    });
    metrics = new Metrics();
    mockAgent = new Undici.MockAgent();
    mockAgent.disableNetConnect();
    gateway = mockAgent.get('http://127.0.0.1:8075');

    httpClient = createClient('web');
  });

  test('Sends the origin path and query to the gateway with the control headers', async () => {
    gateway
      .intercept({
        path: '/session/minecraft/profile/069a79f444e94726a5befca90e38aaf5',
        query: { unsigned: 'false' },
        method: 'GET',
        headers: {
          'x-egress-origin': 'https://sessionserver.mojang.com',
          'x-egress-client': 'spraxapi-web',
          'x-egress-priority': 'interactive',
          accept: 'application/json',
        },
      })
      .reply(200, { id: '069a79f444e94726a5befca90e38aaf5' }, { headers: { 'x-egress-route': 'friend-box', 'x-egress-attempts': '1' } });

    const response = await httpClient.get('https://sessionserver.mojang.com/session/minecraft/profile/069a79f444e94726a5befca90e38aaf5?unsigned=false');

    expect(response.statusCode).toBe(200);
    expect(response.parseBodyAsJson()).toEqual({ id: '069a79f444e94726a5befca90e38aaf5' });
    expect(response.getHeader('x-egress-route')).toBe('friend-box');
  });

  test('Merges a passed query into a URL that already has one', async () => {
    gateway.intercept({ path: '/lookup', query: { unsigned: 'false', page: '2' }, method: 'GET' }).reply(200, 'OK');

    const response = await httpClient.get('https://api.minecraftservices.com/lookup?unsigned=false', { query: { page: 2 } });

    expect(response.statusCode).toBe(200);
  });

  test.for([
    'https://textures.minecraft.net//127.0.0.1:6379/secret',
    'https://textures.minecraft.net/a/../..//127.0.0.1:6379/secret',
  ])('Keeps a path that looks protocol-relative on the gateway host for %s', async (url) => {
    gateway
      .intercept({ path: (path) => path === '//127.0.0.1:6379/secret', method: 'GET', headers: { 'x-egress-origin': 'https://textures.minecraft.net' } })
      .reply(200, 'served by gateway');

    const response = await httpClient.get(url);

    expect(response.parseBodyAsText()).toBe('served by gateway');
  });

  test('Refuses a response body above 20 MiB', async ({ onTestFinished }) => {
    const mebibyte = Buffer.alloc(1024 * 1024);
    const fakeGateway = Http.createServer((_request, response) => {
      response.writeHead(200, { 'content-length': String(21 * mebibyte.length) });
      Stream.Readable.from(Array.from({ length: 21 }, () => mebibyte)).pipe(response);
    });
    onTestFinished(() => new Promise<void>((resolve) => fakeGateway.close(() => resolve())));
    await new Promise<void>((resolve) => fakeGateway.listen(0, '127.0.0.1', resolve));
    const port = (fakeGateway.address() as Net.AddressInfo).port;
    appConfiguration = createStrictDeepMock<AppConfiguration>({ config: { egressGatewayUrl: `http://127.0.0.1:${port}` } });
    httpClient = new EgressGatewayHttpClient(appConfiguration, 'web', metrics);

    await expect(httpClient.get('https://textures.minecraft.net/huge.png')).rejects.toMatchObject({ code: 'UND_ERR_RES_EXCEEDED_MAX_SIZE' });
  });

  test('Keeps a non-default origin port in the origin header', async () => {
    gateway.intercept({ path: '/', method: 'GET', headers: { 'x-egress-origin': 'https://checkip.sprax.dev:8443' } }).reply(200, 'OK');

    await expect(httpClient.get('https://checkip.sprax.dev:8443/')).resolves.toMatchObject({ statusCode: 200 });
  });

  test('Uses the background priority and client name for the queue worker', async () => {
    httpClient = createClient('queue-worker');
    gateway.intercept({ path: '/', method: 'GET', headers: { 'x-egress-client': 'spraxapi-queue-worker', 'x-egress-priority': 'background' } }).reply(200, 'OK');

    await expect(httpClient.get('https://textures.minecraft.net/')).resolves.toMatchObject({ statusCode: 200 });
  });

  test('Returns an origin error status unchanged when the gateway did not produce it', async () => {
    gateway.intercept({ path: '/missing', method: 'GET' }).reply(500, 'origin broke', { headers: { 'x-egress-route': 'direct' } });

    const response = await httpClient.get('https://sessionserver.mojang.com/missing');

    expect(response.statusCode).toBe(500);
    expect(response.parseBodyAsText()).toBe('origin broke');
  });

  test('Maps forbidden-target to the non-unicast error', async () => {
    gateway.intercept({ path: '/skin.png', method: 'GET' }).reply(403, 'forbidden', { headers: { 'x-egress-error': 'forbidden-target' } });

    await expect(httpClient.get('https://evil.example/skin.png')).rejects.toThrow(ResolvedToNonUnicastIpError);
    expect(SentrySdk.logAndCaptureWarning).not.toHaveBeenCalled();
  });

  test.for(['no-route', 'upstream-failed', 'timeout', 'dns-failed', 'bad-request'])('Throws a gateway error for %s', async (code) => {
    gateway
      .intercept({ path: '/', method: 'GET' })
      .reply(503, 'nope', { headers: { 'x-egress-error': code, 'x-egress-route': 'dc-http', 'x-egress-attempts': '3' } })
      .times(2);

    await expect(httpClient.get('https://api.mojang.com/')).rejects.toThrow(EgressGatewayError);
    await expect(httpClient.get('https://api.mojang.com/')).rejects.not.toThrow(EgressGatewayUnreachableError);
  });

  test('Records the route and attempt count on a gateway error', async () => {
    gateway
      .intercept({ path: '/', method: 'GET' })
      .reply(502, 'all routes failed', { headers: { 'x-egress-error': 'upstream-failed', 'x-egress-route': 'dc-http', 'x-egress-attempts': '3' } });

    await expect(httpClient.get('https://api.mojang.com/')).rejects.toMatchObject({ code: 'upstream-failed', statusCode: 502, route: 'dc-http', attempts: 3 });
    expect(SentrySdk.logAndCaptureWarning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('upstream-failed'), expect.objectContaining({ route: 'dc-http', attempts: 3 }));
  });

  test('Reports a refused connection to the gateway as unreachable', async () => {
    gateway.intercept({ path: '/', method: 'GET' }).replyWithError(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8075'), { code: 'ECONNREFUSED' }));

    await expect(httpClient.get('https://api.mojang.com/')).rejects.toThrow(EgressGatewayUnreachableError);
  });

  test('Lets a non-transport undici error through untouched', async () => {
    gateway.intercept({ path: '/', method: 'GET' }).replyWithError(Object.assign(new Error('content-length mismatch'), { code: 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH' }));

    await expect(httpClient.get('https://api.mojang.com/')).rejects.not.toThrow(EgressGatewayError);
  });

  test('Refuses an origin that is a private IP literal before contacting the gateway', async () => {
    await expect(httpClient.get('http://10.0.0.1/')).rejects.toThrow(ResolvedToNonUnicastIpError);
  });

  test('Counts a gateway-carried response under the gateway egress', async () => {
    gateway.intercept({ path: '/', method: 'GET' }).reply(200, 'OK');

    await httpClient.get('https://sessionserver.mojang.com/');

    expect(metrics.toPrometheusMetrics()).toContain('hostname="sessionserver.mojang.com", status_code="200", egress="gateway"} 1');
  });
});
