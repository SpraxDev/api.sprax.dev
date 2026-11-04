import ServerStatusPingError from './ServerStatusPingError.js';

export default class TargetUnreachableError extends ServerStatusPingError {
  constructor(reason: string) {
    super(`Target unreachable: ${reason}`);
  }
}
