import Net from 'node:net';
import type { EgressMode } from '../../config/AppConfiguration.js';
import TcpConnectionFactory, { PING_SOCKET_IDLE_TIMEOUT_MS } from './TcpConnectionFactory.js';

export default class DirectTcpConnectionFactory implements TcpConnectionFactory {
  readonly egress: EgressMode = 'direct';

  async connect(ip: string, port: number): Promise<Net.Socket> {
    return Net.createConnection({
      host: ip,
      port,
      timeout: PING_SOCKET_IDLE_TIMEOUT_MS,
      noDelay: true,

      lookup: (_host, _options, callback) => {
        callback(new Error('DNS lookups are not supported'), '');
      },
    });
  }
}
