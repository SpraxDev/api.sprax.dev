import Net from 'node:net';
import { vitest } from 'vitest';
import DirectTcpConnectionFactory from '../../../../src/net/tcp/DirectTcpConnectionFactory.js';

describe(DirectTcpConnectionFactory, () => {
  let factory: DirectTcpConnectionFactory;

  beforeEach(() => {
    vitest.spyOn(Net, 'createConnection').mockReturnValue(new Net.Socket());
    factory = new DirectTcpConnectionFactory();
  });

  test('Opens a direct connection to the resolved address with the ping timeout', async () => {
    await factory.connect('203.0.113.5', 25565);

    expect(Net.createConnection).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ host: '203.0.113.5', port: 25565, timeout: 2000, noDelay: true }));
  });

  test('Refuses to resolve hostnames itself', async () => {
    await factory.connect('203.0.113.5', 25565);
    const options = vitest.mocked(Net.createConnection).mock.calls[0][0] as unknown as Net.TcpNetConnectOpts & { lookup: Net.LookupFunction };
    const callback = vitest.fn();

    options.lookup('play.example.net', {}, callback);

    expect(callback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'DNS lookups are not supported' }), '');
  });

  test('Reports itself as the direct egress', () => {
    expect(factory.egress).toBe('direct');
  });
});
