import { inject, singleton } from 'tsyringe';
import { ContainerTokens, IS_PRODUCTION } from '../../../constants.js';
import type TcpConnectionFactory from '../../../net/tcp/TcpConnectionFactory.js';
import type AbstractMinecraftServerPing from './AbstractMinecraftServerPing.js';
import type { PingResult } from './AbstractMinecraftServerPing.js';
import ProtocolViolationError from './error/ProtocolViolationError.js';
import SocketClosedError from './error/SocketClosedError.js';
import LatestServerStatusPinger from './LatestServerStatusPinger.js';
import LegacyServerStatusPinger from './LegacyServerStatusPinger.js';
import ServerHostResolver from './resolve/ServerHostResolver.js';

type Protocol = 'latest' | 'legacy';

@singleton()
export default class MinecraftServerStatusPinger {
  private static readonly DEBUG_LOGGING = !IS_PRODUCTION;

  constructor(
    private readonly serverHostResolver: ServerHostResolver,
    @inject(ContainerTokens.TCP_CONNECTION_FACTORY) private readonly connectionFactory: TcpConnectionFactory,
  ) {
  }

  async ping(host: string, port: number): Promise<PingResult> {
    const [hostToPing, portToPing] = await this.serverHostResolver.resolve(host, port);
    const latest = (): LatestServerStatusPinger => new LatestServerStatusPinger(this.connectionFactory, host, port, hostToPing, portToPing);
    const legacy = (): LegacyServerStatusPinger => new LegacyServerStatusPinger(this.connectionFactory, host, port, hostToPing, portToPing);

    try {
      return await this.attempt(latest(), 'latest');
    } catch (err: any) {
      if (this.shouldTryLegacyProtocol(err)) {
        try {
          return await this.attempt(legacy(), 'legacy');
        } catch (err: any) {
          if (err instanceof SocketClosedError) {
            await this.sleep(4000);
            return await this.attempt(legacy(), 'legacy');
          }
        }
      }

      throw err;
    }
  }

  private shouldTryLegacyProtocol(err: any): boolean {
    return err instanceof ProtocolViolationError || err instanceof SocketClosedError || err.code === 'ECONNRESET';
  }

  private async attempt(pinger: AbstractMinecraftServerPing, protocol: Protocol): Promise<PingResult> {
    this.logAttempt(pinger, protocol);
    try {
      const result = await pinger.ping();
      this.log(`<< online, rtt=${result.rttInMs}ms`);
      return result;
    } catch (err: any) {
      this.log(`<< failed: ${err.message}`);
      throw err;
    }
  }

  private logAttempt(pinger: AbstractMinecraftServerPing, protocol: Protocol): void {
    this.log(`>> ${pinger.describeTarget()} (via=${this.connectionFactory.egress}, protocol=${protocol})`);
  }

  private log(message: string): void {
    if (MinecraftServerStatusPinger.DEBUG_LOGGING) {
      console.debug(`[ServerPing] ${message}`);
    }
  }

  private async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
