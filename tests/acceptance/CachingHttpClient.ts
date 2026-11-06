import type { GetRequestOptions, HttpResponse } from '@spraxdev/node-commons/http';
import AutoProxiedHttpClient from '../../src/http/clients/AutoProxiedHttpClient.js';

export default class CachingHttpClient extends AutoProxiedHttpClient {
  private static readonly cachedResponses = new Map<string, Promise<HttpResponse>>();

  get(url: string, options?: GetRequestOptions): Promise<HttpResponse> {
    const key = JSON.stringify([url, options]);

    let response = CachingHttpClient.cachedResponses.get(key);
    if (response == null) {
      response = super.get(url, options);
      CachingHttpClient.cachedResponses.set(key, response);
      response.then(
        (res) => {
          if (!this.shouldCache(res)) {
            CachingHttpClient.cachedResponses.delete(key);
          }
        },
        () => CachingHttpClient.cachedResponses.delete(key),
      );
    }
    return response;
  }

  private shouldCache(response: HttpResponse): boolean {
    return response.statusCode !== 429 && response.statusCode < 500;
  }
}
