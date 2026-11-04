import type Net from 'node:net';
import type { EgressMode } from '../../config/AppConfiguration.js';

export const PING_SOCKET_IDLE_TIMEOUT_MS = 2000;

export default interface TcpConnectionFactory {
  readonly egress: EgressMode;

  connect(ip: string, port: number): Promise<Net.Socket>;
}
