import Metrics from '../../../src/metrics/Metrics.js';

describe(Metrics, () => {
  let metrics: Metrics;

  beforeEach(() => {
    metrics = new Metrics();
  });

  test('Labels outgoing requests with the egress that carried them', () => {
    metrics.collectOutgoingHttpRequest('GET', 'https://sessionserver.mojang.com/session/minecraft/profile/abc', 200, 'gateway');
    metrics.collectOutgoingHttpRequest('GET', 'https://sessionserver.mojang.com/session/minecraft/profile/abc', 200, 'direct');
    metrics.collectOutgoingHttpRequest('GET', 'https://sessionserver.mojang.com/session/minecraft/profile/def', 200, 'gateway');

    const output = metrics.toPrometheusMetrics();

    expect(output).toContain('http_outgoing_requests{method="GET", hostname="sessionserver.mojang.com", status_code="200", egress="gateway"} 2');
    expect(output).toContain('http_outgoing_requests{method="GET", hostname="sessionserver.mojang.com", status_code="200", egress="direct"} 1');
  });

  test('Aggregates unknown hosts as miscellaneous', () => {
    metrics.collectOutgoingHttpRequest('GET', 'https://example.org/skin.png', 404, 'direct');

    expect(metrics.toPrometheusMetrics()).toContain('http_outgoing_requests{method="GET", hostname="miscellaneous", status_code="404", egress="direct"} 1');
  });

  test('Prints a zero sample when nothing was collected', () => {
    expect(metrics.toPrometheusMetrics()).toContain('http_outgoing_requests{method="GET", hostname="miscellaneous", status_code="200", egress="direct"} 0');
  });
});
