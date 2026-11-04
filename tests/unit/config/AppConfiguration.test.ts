import AppConfiguration, { AppConfig } from '../../../src/config/AppConfiguration.js';

describe('AppConfiguration', () => {
  let backupEnv: NodeJS.ProcessEnv;
  beforeEach(() => {
    backupEnv = process.env;
    process.env = {};
  });
  afterEach(() => {
    process.env = backupEnv;
  });

  test('Default values without any env vars', () => {
    const config = new AppConfiguration();

    expect(config.config).toEqual<AppConfig>({
      serverInterface: '0.0.0.0',
      serverPort: 8087,
      proxyServerUris: '',
      questDbMetricsConfig: '',
      workerTickIntervalDynamic: false,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test('Configuration object is frozen', () => {
    const config = new AppConfiguration();
    expect(Object.isFrozen(config.config)).toBe(true);
    expect(Object.isFrozen(config.config.serverInterface)).toBe(true);
    expect(Object.isFrozen(config.config.serverPort)).toBe(true);
    expect(Object.isFrozen(config.config.proxyServerUris)).toBe(true);
    expect(Object.isFrozen(config.config.questDbMetricsConfig)).toBe(true);
  });

  test.each(['0.0.0.0', '127.0.0.1', '[::1]'])('Configured serverInterface: %s', (interfaceValue: string) => {
    process.env.SPRAXAPI_SERVER_INTERFACE = interfaceValue;

    const config = new AppConfiguration();
    expect(config.config).toEqual<AppConfig>({
      serverInterface: interfaceValue,
      serverPort: 8087,
      proxyServerUris: '',
      questDbMetricsConfig: '',
      workerTickIntervalDynamic: false,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test.each(['abc', '0'])('Invalid port: %s', (portValue: string) => {
    process.env.SPRAXAPI_SERVER_PORT = portValue;

    const config = new AppConfiguration();
    expect(config.config).toEqual<AppConfig>({
      serverInterface: '0.0.0.0',
      serverPort: 8087,
      proxyServerUris: '',
      questDbMetricsConfig: '',
      workerTickIntervalDynamic: false,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test.each([
    '',
    'socks5://[::1]:1080',
    'https://localhost?name=test,socks5://[::1]:1081',
  ])('Configured valid proxy server uris: %s', (proxyServerUris: string) => {
    process.env.PROXY_SERVER_URIS = proxyServerUris;

    const config = new AppConfiguration();
    expect(config.config).toEqual<AppConfig>({
      serverInterface: '0.0.0.0',
      serverPort: 8087,
      proxyServerUris,
      questDbMetricsConfig: '',
      workerTickIntervalDynamic: false,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test.each([
    '',
    'http::addr=localhost:9000',
  ])('Configured QuestDB-Metrics-Config: %s', (questDbMetricsConfig: string) => {
    process.env.QUESTDB_METRICS_CONFIG = questDbMetricsConfig;

    const config = new AppConfiguration();
    expect(config.config).toEqual<AppConfig>({
      serverInterface: '0.0.0.0',
      serverPort: 8087,
      proxyServerUris: '',
      questDbMetricsConfig,
      workerTickIntervalDynamic: false,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test.each([
    ['', false],
    ['0', false],
    ['false', false],
    ['true', false],
    ['1', true],
  ])('Configured workerTickIntervalDynamic: %s', (value: string, expectedValue: boolean) => {
    process.env.WORKER_TICK_INTERVAL_DYNAMIC = value;

    const config = new AppConfiguration();
    expect(config.config).toEqual<AppConfig>({
      serverInterface: '0.0.0.0',
      serverPort: 8087,
      proxyServerUris: '',
      questDbMetricsConfig: '',
      workerTickIntervalDynamic: expectedValue,
      egressMode: 'direct',
      egressGatewayUrl: '',
      egressGatewaySocks5: '',
      egressDirectFailover: false,
      importTasksPerMinute: 24,
    });
  });

  test('configure object frozen recursively', () => {
    process.env.PROXY_SERVER_URIS = ['abc'] as any; // hacky because currently, the config is not nested

    const config = new AppConfiguration();
    expect(Object.isFrozen(config.config)).toBe(true);
    expect(Object.isFrozen(config.config.proxyServerUris)).toBe(true);
  });
  describe('egress configuration', () => {
    test('Reads a gateway deployment', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'http://127.0.0.1:8075';
      process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 = '127.0.0.1:1080';

      const config = new AppConfiguration();

      expect(config.config.egressMode).toBe('gateway');
      expect(config.config.egressGatewayUrl).toBe('http://127.0.0.1:8075');
      expect(config.config.egressGatewaySocks5).toBe('127.0.0.1:1080');
    });

    test('Rejects an unknown egress mode', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'proxy';

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_EGRESS_MODE must be "direct" or "gateway"');
    });

    test('Requires the gateway URL in gateway mode', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 = '127.0.0.1:1080';

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_EGRESS_GATEWAY_URL is required in gateway mode');
    });

    test('Requires the SOCKS5 address in gateway mode', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'http://127.0.0.1:8075';

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_EGRESS_GATEWAY_SOCKS5 is required in gateway mode');
    });

    test('Accepts an IPv6 SOCKS5 address', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'http://127.0.0.1:8075';
      process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 = '[::1]:1080';

      const config = new AppConfiguration();

      expect(config.config.egressGatewaySocks5).toBe('[::1]:1080');
    });

    test.for(['127.0.0.1', '127.0.0.1:abc', '127.0.0.1:1080/x', '127.0.0.1:70000', 'user@127.0.0.1:1080', 'socks5://127.0.0.1:1080'])('Rejects "%s" as the SOCKS5 address', (value) => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'http://127.0.0.1:8075';
      process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 = value;

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_EGRESS_GATEWAY_SOCKS5 must be host:port');
    });

    test('Rejects a gateway URL that is not http or https', () => {
      process.env.SPRAXAPI_EGRESS_MODE = 'gateway';
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'socks5://127.0.0.1:8075';
      process.env.SPRAXAPI_EGRESS_GATEWAY_SOCKS5 = '127.0.0.1:1080';

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_EGRESS_GATEWAY_URL must be an http or https URL');
    });

    test('Ignores gateway settings in direct mode', () => {
      process.env.SPRAXAPI_EGRESS_GATEWAY_URL = 'not a url';

      const config = new AppConfiguration();

      expect(config.config.egressMode).toBe('direct');
    });

    test.for([
      { value: '1', expected: true },
      { value: 'true', expected: false },
      { value: 'yes', expected: false },
      { value: 'on', expected: false },
      { value: 'TRUE', expected: false },
      { value: '0', expected: false },
      { value: '', expected: false },
    ])('Direct failover is $expected for "$value"', ({ value, expected }) => {
      process.env.SPRAXAPI_EGRESS_DIRECT_FAILOVER = value;

      const config = new AppConfiguration();

      expect(config.config.egressDirectFailover).toBe(expected);
    });
  });

  describe('import queue throughput', () => {
    test('Defaults to 24 tasks per minute', () => {
      const config = new AppConfiguration();

      expect(config.config.importTasksPerMinute).toBe(24);
    });

    test('Reads the configured tasks per minute', () => {
      process.env.SPRAXAPI_IMPORT_TASKS_PER_MINUTE = '90';

      const config = new AppConfiguration();

      expect(config.config.importTasksPerMinute).toBe(90);
    });

    test.for(['0', '-5', 'fast', '1.5'])('Rejects "%s" as tasks per minute', (value) => {
      process.env.SPRAXAPI_IMPORT_TASKS_PER_MINUTE = value;

      expect(() => new AppConfiguration()).toThrow('SPRAXAPI_IMPORT_TASKS_PER_MINUTE must be a positive integer');
    });
  });
});
