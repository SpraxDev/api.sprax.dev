import Net from 'node:net';
import { type Mock, vitest } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import SocketClosedError from '../../../../../src/minecraft/server/ping/error/SocketClosedError.js';
import TargetUnreachableError from '../../../../../src/minecraft/server/ping/error/TargetUnreachableError.js';
import MinecraftServerStatusPinger from '../../../../../src/minecraft/server/ping/MinecraftServerStatusPinger.js';
import MinecraftPacketBuilder from '../../../../../src/minecraft/server/ping/protocol/MinecraftPacketBuilder.js';
import ServerHostResolver from '../../../../../src/minecraft/server/ping/resolve/ServerHostResolver.js';
import type TcpConnectionFactory from '../../../../../src/net/tcp/TcpConnectionFactory.js';
import { createStrictDeepMock } from '../../../../test-helpers.js';

class FakeConnectionFactory implements TcpConnectionFactory {
  readonly egress = 'gateway' as const;
  readonly connect: Mock<TcpConnectionFactory['connect']> = vitest.fn();
}

function closingSocket(): Net.Socket {
  const socket = new Net.Socket();
  socket.write = (() => true) as Net.Socket['write'];
  setImmediate(() => socket.emit('close'));
  return socket;
}

function answeringSocket(reply: Buffer): Net.Socket {
  const socket = new Net.Socket();
  let writes = 0;
  socket.write = ((_data: unknown, callback?: () => void) => {
    ++writes;
    callback?.();
    if (writes === 2) {
      setImmediate(() => socket.emit('data', reply));
    }
    return true;
  }) as Net.Socket['write'];
  socket.destroy = (() => socket) as Net.Socket['destroy'];
  setImmediate(() => socket.emit('connect'));
  return socket;
}

function statusPacket(status: object): Buffer {
  return new MinecraftPacketBuilder()
    .writeVarInt(0x00)
    .writeString(JSON.stringify(status))
    .buildAndClear();
}

describe(MinecraftServerStatusPinger, () => {
  let serverHostResolver: DeepMockProxy<ServerHostResolver>;
  let connectionFactory: FakeConnectionFactory;
  let pinger: MinecraftServerStatusPinger;

  beforeEach(() => {
    (MinecraftServerStatusPinger as any).DEBUG_LOGGING = false;
    vitest.spyOn(console, 'debug').mockReturnValue(undefined);

    serverHostResolver = createStrictDeepMock<ServerHostResolver>();
    serverHostResolver.resolve.mockResolvedValue(['203.0.113.5', 25565]);
    connectionFactory = new FakeConnectionFactory();
    pinger = new MinecraftServerStatusPinger(serverHostResolver, connectionFactory);
  });

  afterEach(() => {
    vitest.useRealTimers();
  });

  test('Connects to the resolved address through the connection factory', async () => {
    connectionFactory.connect.mockImplementation(async () => closingSocket());

    await pinger.ping('play.example.net', 25565).catch(() => undefined);

    expect(connectionFactory.connect).toHaveBeenCalledWith('203.0.113.5', 25565);
  });

  test('Returns the parsed status when the server answers the modern ping', async () => {
    connectionFactory.connect.mockImplementation(async () => answeringSocket(statusPacket({
      version: { name: '1.21', protocol: 767 },
      players: { max: 20, online: 3 },
      description: { text: 'Hi' },
    })));

    const result = await pinger.ping('play.example.net', 25565);

    expect(result.resolvedIp).toBe('203.0.113.5');
    expect(result.legacyPing).toBeUndefined();
    expect(result.status.players).toEqual({ max: 20, online: 3 });
  });

  test('Falls back to the legacy protocol when the server closes the connection without data', async () => {
    vitest.useFakeTimers({ toFake: ['setTimeout'] });
    connectionFactory.connect.mockImplementation(async () => closingSocket());

    const pending = pinger.ping('play.example.net', 25565);
    await vitest.waitFor(() => expect(vitest.getTimerCount()).toBe(1), { timeout: 2000 });
    await vitest.advanceTimersByTimeAsync(4000);

    await expect(pending).rejects.toThrow(SocketClosedError);
    expect(connectionFactory.connect).toHaveBeenCalledTimes(3);
  });

  test('Reports an unreachable target without trying the legacy protocol', async () => {
    connectionFactory.connect.mockRejectedValue(new TargetUnreachableError('HostUnreachable'));

    await expect(pinger.ping('play.example.net', 25565)).rejects.toThrow(TargetUnreachableError);
    expect(connectionFactory.connect).toHaveBeenCalledTimes(1);
  });
});
