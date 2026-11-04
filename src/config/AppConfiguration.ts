import { singleton } from 'tsyringe';

export type EgressMode = 'direct' | 'gateway';

export type AppConfig = {
  serverInterface: string;
  serverPort: number;
  proxyServerUris: string;
  questDbMetricsConfig: string;

  egressMode: EgressMode;
  egressGatewayUrl: string;
  egressGatewaySocks5: string;
  egressDirectFailover: boolean;

  importTasksPerMinute: number;
  workerTickIntervalDynamic: boolean;
};

@singleton()
export default class AppConfiguration {
  public readonly config: AppConfig;

  constructor() {
    const config: AppConfig = {
      serverInterface: process.env.SPRAXAPI_SERVER_INTERFACE ?? '0.0.0.0',
      serverPort: Number.parseInt(process.env.SPRAXAPI_SERVER_PORT ?? '', 10) || 8087,
      proxyServerUris: process.env.PROXY_SERVER_URIS ?? '',
      questDbMetricsConfig: process.env.QUESTDB_METRICS_CONFIG ?? '',

      egressMode: this.parseEgressMode(process.env.SPRAXAPI_EGRESS_MODE),
      egressGatewayUrl: process.env.SPRAXAPI_EGRESS_GATEWAY_URL ?? '',
      egressGatewaySocks5: process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 ?? '',
      egressDirectFailover: process.env.SPRAXAPI_EGRESS_DIRECT_FAILOVER === '1',

      importTasksPerMinute: this.parseImportTasksPerMinute(process.env.SPRAXAPI_IMPORT_TASKS_PER_MINUTE),
      workerTickIntervalDynamic: process.env.WORKER_TICK_INTERVAL_DYNAMIC === '1',
    };
    this.validateGatewaySettings(config);

    this.config = this.deepFreeze(config);
  }

  private parseEgressMode(raw: string | undefined): EgressMode {
    if (raw == null || raw === '' || raw === 'direct') {
      return 'direct';
    }
    if (raw === 'gateway') {
      return 'gateway';
    }
    throw new Error(`SPRAXAPI_EGRESS_MODE must be "direct" or "gateway" (got ${JSON.stringify(raw)})`);
  }

  private parseImportTasksPerMinute(raw: string | undefined): number {
    if (raw == null || raw === '') {
      return 24;
    }
    if (!/^\d+$/.test(raw) || Number.parseInt(raw, 10) < 1) {
      throw new Error(`SPRAXAPI_IMPORT_TASKS_PER_MINUTE must be a positive integer (got ${JSON.stringify(raw)})`);
    }
    return Number.parseInt(raw, 10);
  }

  private validateGatewaySettings(config: AppConfig): void {
    if (config.egressMode !== 'gateway') {
      return;
    }
    if (config.egressGatewayUrl === '') {
      throw new Error('SPRAXAPI_EGRESS_GATEWAY_URL is required in gateway mode');
    }
    if (!this.isHttpUrl(config.egressGatewayUrl)) {
      throw new Error('SPRAXAPI_EGRESS_GATEWAY_URL must be an http or https URL');
    }
    if (config.egressGatewaySocks5 === '') {
      throw new Error('SPRAXAPI_EGRESS_GATEWAY_SOCKS5 is required in gateway mode');
    }
    if (!this.isHostAndPort(config.egressGatewaySocks5)) {
      throw new Error('SPRAXAPI_EGRESS_GATEWAY_SOCKS5 must be host:port');
    }
  }

  private isHostAndPort(value: string): boolean {
    if (value.includes('/') || value.includes('@')) {
      return false;
    }
    try {
      const parsed = new URL(`socks5://${value}`);
      return parsed.hostname !== '' && parsed.port !== '';
    } catch {
      return false;
    }
  }

  private isHttpUrl(value: string): boolean {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }

  private deepFreeze(obj: any): any {
    for (const key of Object.keys(obj)) {
      if (typeof obj[key] === 'object') {
        this.deepFreeze(obj[key]);
      }
    }
    return Object.freeze(obj);
  }
}
