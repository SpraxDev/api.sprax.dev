import EgressGatewayError from './EgressGatewayError.js';

export default class EgressGatewayUnreachableError extends EgressGatewayError {
  constructor(message: string, cause: unknown) {
    super('unreachable', 0, message, null, null, { cause });
    this.message = `Egress gateway unreachable: ${message}`;
  }
}
