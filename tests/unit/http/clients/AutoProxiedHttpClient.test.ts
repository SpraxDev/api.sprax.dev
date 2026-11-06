import { HttpResponse } from '@spraxdev/node-commons/http';
import { vitest } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import AppConfiguration from '../../../../src/config/AppConfiguration.js';
import AutoProxiedHttpClient from '../../../../src/http/clients/AutoProxiedHttpClient.js';
import EgressGatewayHttpClient from '../../../../src/http/clients/EgressGatewayHttpClient.js';
import EgressGatewayError from '../../../../src/http/clients/errors/EgressGatewayError.js';
import EgressGatewayUnreachableError from '../../../../src/http/clients/errors/EgressGatewayUnreachableError.js';
import SimpleHttpClient from '../../../../src/http/clients/SimpleHttpClient.js';
import ResolvedToNonUnicastIpError from '../../../../src/http/dns/errors/ResolvedToNonUnicastIpError.js';
import SentrySdk from '../../../../src/util/SentrySdk.js';
import { createStrictDeepMock } from '../../../test-helpers.js';

describe(AutoProxiedHttpClient, () => {
  const okResponse = new HttpResponse(200, new Map(), Buffer.from('OK'));
  const unreachable = new EgressGatewayUnreachableError('connect ECONNREFUSED', new Error('connect ECONNREFUSED'));

  let simpleHttpClient: DeepMockProxy<SimpleHttpClient>;
  let egressGatewayHttpClient: DeepMockProxy<EgressGatewayHttpClient>;
  let facade: AutoProxiedHttpClient;

  function createFacade(egressMode: 'direct' | 'gateway', egressDirectFailover: boolean): AutoProxiedHttpClient {
    const appConfiguration = createStrictDeepMock<AppConfiguration>({ config: { egressMode, egressDirectFailover } });
    return new AutoProxiedHttpClient(appConfiguration, simpleHttpClient, egressGatewayHttpClient);
  }

  beforeEach(() => {
    vitest.spyOn(SentrySdk, 'logAndCaptureWarning').mockReturnValue(undefined);
    simpleHttpClient = createStrictDeepMock<SimpleHttpClient>();
    egressGatewayHttpClient = createStrictDeepMock<EgressGatewayHttpClient>();
  });

  describe('in direct mode', () => {
    beforeEach(() => {
      facade = createFacade('direct', false);
    });

    test('Sends every request through the direct client', async () => {
      simpleHttpClient.get.mockResolvedValue(okResponse);

      await expect(facade.get('https://example.org/skin.png')).resolves.toBe(okResponse);
      expect(simpleHttpClient.get).toHaveBeenCalledExactlyOnceWith('https://example.org/skin.png', undefined);
    });

    test('Does not retry a failed direct request', async () => {
      simpleHttpClient.get.mockRejectedValue(new Error('socket hang up'));

      await expect(facade.get('https://example.org/skin.png')).rejects.toThrow('socket hang up');
      expect(simpleHttpClient.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('in gateway mode without failover', () => {
    beforeEach(() => {
      facade = createFacade('gateway', false);
    });

    test('Sends every request through the gateway client', async () => {
      egressGatewayHttpClient.get.mockResolvedValue(okResponse);

      await expect(facade.get('https://sessionserver.mojang.com/x')).resolves.toBe(okResponse);
      expect(egressGatewayHttpClient.get).toHaveBeenCalledExactlyOnceWith('https://sessionserver.mojang.com/x', undefined);
    });

    test('Propagates an unreachable gateway', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(unreachable);

      await expect(facade.get('https://sessionserver.mojang.com/x')).rejects.toThrow(EgressGatewayUnreachableError);
    });
  });

  describe('in gateway mode with failover', () => {
    beforeEach(() => {
      facade = createFacade('gateway', true);
    });

    test('Fetches a trusted host directly when the gateway is unreachable', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(unreachable);
      simpleHttpClient.get.mockResolvedValue(okResponse);

      await expect(facade.get('https://sessionserver.mojang.com/x')).resolves.toBe(okResponse);
      expect(simpleHttpClient.get).toHaveBeenCalledExactlyOnceWith('https://sessionserver.mojang.com/x', undefined);
      expect(SentrySdk.logAndCaptureWarning).toHaveBeenCalledOnce();
    });

    test('Does not fail over for a host outside the trusted list', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(unreachable);

      await expect(facade.get('https://evil.example/skin.png')).rejects.toThrow(EgressGatewayUnreachableError);
      expect(simpleHttpClient.get).not.toHaveBeenCalled();
    });

    test('Does not fail over on no-route', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(new EgressGatewayError('no-route', 503, 'no eligible route', null, null));

      await expect(facade.get('https://sessionserver.mojang.com/x')).rejects.toMatchObject({ code: 'no-route' });
      expect(simpleHttpClient.get).not.toHaveBeenCalled();
    });

    test('Does not fail over on upstream-failed', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(new EgressGatewayError('upstream-failed', 502, 'all attempts failed', 'dc-http', 3));

      await expect(facade.get('https://sessionserver.mojang.com/x')).rejects.toMatchObject({ code: 'upstream-failed' });
      expect(simpleHttpClient.get).not.toHaveBeenCalled();
    });

    test('Does not fail over on a forbidden target', async () => {
      egressGatewayHttpClient.get.mockRejectedValue(new ResolvedToNonUnicastIpError('forbidden by egress gateway'));

      await expect(facade.get('https://sessionserver.mojang.com/x')).rejects.toThrow(ResolvedToNonUnicastIpError);
      expect(simpleHttpClient.get).not.toHaveBeenCalled();
    });

    test('Fails over a POST the same way as a GET', async () => {
      egressGatewayHttpClient.post.mockRejectedValue(unreachable);
      simpleHttpClient.post.mockResolvedValue(okResponse);

      await expect(facade.post('https://api.minecraftservices.com/x', { body: '[]' })).resolves.toBe(okResponse);
      expect(simpleHttpClient.post).toHaveBeenCalledExactlyOnceWith('https://api.minecraftservices.com/x', { body: '[]' });
    });
  });
});
