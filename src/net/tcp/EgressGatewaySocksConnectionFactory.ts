import type Net from 'node:net';
import { SocksClient, SocksClientError } from 'socks';
import type { EgressMode } from '../../config/AppConfiguration.js';
import ResolvedToNonUnicastIpError from '../../http/dns/errors/ResolvedToNonUnicastIpError.js';
import TargetUnreachableError from '../../minecraft/server/ping/error/TargetUnreachableError.js';
import TcpConnectionFactory, { PING_SOCKET_IDLE_TIMEOUT_MS } from './TcpConnectionFactory.js';

export type SocksConnect = typeof SocksClient.createConnection;

export default class EgressGatewaySocksConnectionFactory implements TcpConnectionFactory {
  static readonly HANDSHAKE_TIMEOUT_MS = 20_000;
  private static readonly REJECTED_PREFIX = 'Socks5 proxy rejected connection - ';
  private static readonly TIMED_OUT_MESSAGE = 'Proxy connection timed out';

  readonly egress: EgressMode = 'gateway';

  private readonly gatewayHost: string;
  private readonly gatewayPort: number;

  constructor(
    socksAddress: string,
    private readonly createConnection: SocksConnect = SocksClient.createConnection,
  ) {
    const parsed = new URL(`socks5://${socksAddress}`);
    this.gatewayHost = parsed.hostname.replace(/^\[|]$/g, '');
    this.gatewayPort = Number.parseInt(parsed.port, 10) || 1080;
  }

  async connect(ip: string, port: number): Promise<Net.Socket> {
    try {
      return await this.dial(ip, port);
    } catch (err: unknown) {
      if (this.replyName(err) !== 'Failure') {
        this.translate(err, ip, port);
      }
    }

    try {
      return await this.dial(ip, port);
    } catch (err: unknown) {
      if (this.replyName(err) === 'Failure') {
        throw new Error(`Egress gateway route failed twice for ${ip}:${port}`, { cause: err });
      }
      this.translate(err, ip, port);
    }
  }

  private async dial(ip: string, port: number): Promise<Net.Socket> {
    const { socket } = await this.createConnection({
      command: 'connect',
      proxy: { type: 5, host: this.gatewayHost, port: this.gatewayPort },
      destination: { host: ip, port },
      timeout: EgressGatewaySocksConnectionFactory.HANDSHAKE_TIMEOUT_MS,
    });
    socket.setNoDelay(true);
    socket.setTimeout(PING_SOCKET_IDLE_TIMEOUT_MS);
    return socket;
  }

  private replyName(err: unknown): string | null {
    if (!(err instanceof SocksClientError) || !err.message.startsWith(EgressGatewaySocksConnectionFactory.REJECTED_PREFIX)) {
      return null;
    }
    return err.message.substring(EgressGatewaySocksConnectionFactory.REJECTED_PREFIX.length);
  }

  private translate(err: unknown, ip: string, port: number): never {
    switch (this.replyName(err)) {
      case 'NotAllowed':
        throw new ResolvedToNonUnicastIpError('forbidden by egress gateway');
      case 'HostUnreachable':
      case 'ConnectionRefused':
      case 'TTLExpired':
        throw new TargetUnreachableError(this.replyName(err)!);
      case 'NetworkUnreachable':
        throw new Error(`Egress gateway has no route for ${ip}:${port}`, { cause: err });
    }

    if (err instanceof SocksClientError && err.message === EgressGatewaySocksConnectionFactory.TIMED_OUT_MESSAGE) {
      throw new Error(`Egress gateway did not answer within ${EgressGatewaySocksConnectionFactory.HANDSHAKE_TIMEOUT_MS} ms for ${ip}:${port}`, { cause: err });
    }
    throw err;
  }
}
