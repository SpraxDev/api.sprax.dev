export default class EgressGatewayError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    bodyText: string,
    readonly route: string | null,
    readonly attempts: number | null,
    options?: ErrorOptions,
  ) {
    super(`Egress gateway answered ${code} (${statusCode}): ${bodyText}`, options);
  }
}
