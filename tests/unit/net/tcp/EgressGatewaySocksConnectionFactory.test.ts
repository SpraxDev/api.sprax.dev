import Net from 'node:net';
import { SocksClientError } from 'socks';
import { type Mock, vitest } from 'vitest';
import ResolvedToNonUnicastIpError from '../../../../src/http/dns/errors/ResolvedToNonUnicastIpError.js';
import ServerStatusPingError from '../../../../src/minecraft/server/ping/error/ServerStatusPingError.js';
import TargetUnreachableError from '../../../../src/minecraft/server/ping/error/TargetUnreachableError.js';
import EgressGatewaySocksConnectionFactory, { type SocksConnect } from '../../../../src/net/tcp/EgressGatewaySocksConnectionFactory.js';

describe(EgressGatewaySocksConnectionFactory, () => {
  let createConnection: Mock<SocksConnect>;
  let socket: Net.Socket;
  let factory: EgressGatewaySocksConnectionFactory;

  function rejectedBy(reply: string): SocksClientError {
    return new SocksClientError(`Socks5 proxy rejected connection - ${reply}`, {} as any);
  }

  beforeEach(() => {
    socket = new Net.Socket();
    createConnection = vitest.fn();
    createConnection.mockResolvedValue({ socket } as any);
    factory = new EgressGatewaySocksConnectionFactory('127.0.0.1:1080', createConnection);
  });

  test('Opens a SOCKS5 connect to the resolved address through the gateway', async () => {
    await factory.connect('203.0.113.5', 25565);

    expect(createConnection).toHaveBeenCalledExactlyOnceWith({
      command: 'connect',
      proxy: { type: 5, host: '127.0.0.1', port: 1080 },
      destination: { host: '203.0.113.5', port: 25565 },
      timeout: 20_000,
    });
  });

  test('Parses an IPv6 gateway address', async () => {
    factory = new EgressGatewaySocksConnectionFactory('[::1]:1080', createConnection);

    await factory.connect('203.0.113.5', 25565);

    expect(createConnection).toHaveBeenCalledWith(expect.objectContaining({ proxy: { type: 5, host: '::1', port: 1080 } }));
  });

  test('Returns the relay socket with the ping idle timeout set', async () => {
    const result = await factory.connect('203.0.113.5', 25565);

    expect(result).toBe(socket);
    expect(result.timeout).toBe(2000);
  });

  test('Reports itself as the gateway egress', () => {
    expect(factory.egress).toBe('gateway');
  });

  test('Reports a forbidden target as a non-unicast address', async () => {
    createConnection.mockRejectedValue(rejectedBy('NotAllowed'));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toThrow(ResolvedToNonUnicastIpError);
  });

  test.for(['HostUnreachable', 'ConnectionRefused', 'TTLExpired'])('Reports %s as the target being unreachable', async (reply) => {
    createConnection.mockRejectedValue(rejectedBy(reply));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toThrow(new TargetUnreachableError(reply));
  });

  test('Retries once with a fresh connection when a route failed', async () => {
    createConnection
      .mockRejectedValueOnce(rejectedBy('Failure'))
      .mockResolvedValueOnce({ socket } as any);

    await expect(factory.connect('203.0.113.5', 25565)).resolves.toBe(socket);
    expect(createConnection).toHaveBeenCalledTimes(2);
  });

  test('Gives up after a second route failure without calling it offline', async () => {
    createConnection.mockRejectedValue(rejectedBy('Failure'));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toThrow('Egress gateway route failed twice for 203.0.113.5:25565');
    await expect(factory.connect('203.0.113.5', 25565)).rejects.not.toThrow(ServerStatusPingError);
    expect(createConnection).toHaveBeenCalledTimes(4);
  });

  test('Reports no available route as a gateway error, not as offline', async () => {
    createConnection.mockRejectedValue(rejectedBy('NetworkUnreachable'));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toThrow('Egress gateway has no route for 203.0.113.5:25565');
    await expect(factory.connect('203.0.113.5', 25565)).rejects.not.toThrow(ServerStatusPingError);
  });

  test('Reports a gateway that does not answer in time', async () => {
    createConnection.mockRejectedValue(new SocksClientError('Proxy connection timed out', {} as any));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toThrow('did not answer within 20000 ms');
  });

  test('Lets a refused connection to the gateway itself through untouched', async () => {
    createConnection.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1080'), { code: 'ECONNREFUSED' }));

    await expect(factory.connect('203.0.113.5', 25565)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });
});
