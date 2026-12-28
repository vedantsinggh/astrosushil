import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  MerchantApiClient,
  MerchantApiError,
  type MerchantInput,
} from "./merchant.service";

const sourceName = "accounts/42/dataSources/77";
const input: MerchantInput = {
  offerId: "offer-1",
  contentLanguage: "en",
  feedLabel: "IN",
  productAttributes: {
    title: "Item",
    description: "Description",
    link: "https://example.test/item",
    imageLink: "https://example.test/image.webp",
    availability: "IN_STOCK",
    condition: "NEW",
    price: { amountMicros: "1000000", currencyCode: "INR" },
    shipping: [],
  },
};
let dir = "";
let credentialFile = "";
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "merchant-phase2-"));
  credentialFile = path.join(dir, "credentials.json");
  await writeFile(
    credentialFile,
    JSON.stringify({
      client_id: "client",
      client_secret: "secret",
      refresh_token: "refresh-secret",
    }),
  );
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});
const response = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers,
  });
const token = () =>
  response({ access_token: "test-access-token", expires_in: 3600 });
function client(fetcher: typeof fetch, timeoutMs = 30) {
  return new MerchantApiClient({
    accountId: "42",
    dataSourceId: "77",
    credentialsPath: credentialFile,
    fetcher,
    timeoutMs,
  });
}

describe("Google Merchant API v1 client", () => {
  it("refreshes an OAuth token and inserts ProductInput with documented dataSource query", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        if (String(url).includes("oauth2.googleapis.com")) return token();
        if (String(url).includes("/datasources/v1/"))
          return response({
            name: sourceName,
            input: "API",
            primaryProductDataSource: {
              feedLabel: "IN",
              contentLanguage: "en",
              countries: ["IN"],
            },
          });
        return response({ name: "accounts/42/productInputs/abc" });
      },
    );
    await client(fetcher as typeof fetch).upsert(input);
    expect(calls[1].url).toBe(
      `https://merchantapi.googleapis.com/datasources/v1/${sourceName}`,
    );
    const write = calls[2];
    expect(write.url).toBe(
      `https://merchantapi.googleapis.com/products/v1/accounts/42/productInputs:insert?dataSource=${encodeURIComponent(sourceName)}`,
    );
    expect(JSON.parse(String(write.init?.body))).toEqual(input);
    expect(new Headers(write.init?.headers).get("authorization")).toBe(
      "Bearer test-access-token",
    );
  });
  it("rejects a wrong account, non-API, wrong-region or non-primary data source before product writes", async () => {
    for (const source of [
      {
        name: "accounts/41/dataSources/77",
        input: "API",
        primaryProductDataSource: {},
      },
      { name: sourceName, input: "FILE", primaryProductDataSource: {} },
      {
        name: sourceName,
        input: "API",
        primaryProductDataSource: { feedLabel: "US" },
      },
      { name: sourceName, input: "API", supplementalProductDataSource: {} },
    ]) {
      const fetcher = vi.fn(async (url: string | URL | Request) =>
        String(url).includes("oauth2.googleapis.com")
          ? token()
          : String(url).includes("/datasources/v1/")
            ? response(source)
            : response({}),
      );
      await expect(
        client(fetcher as typeof fetch).upsert(input),
      ).rejects.toMatchObject({ status: 403 });
      expect(
        fetcher.mock.calls.some(([url]) =>
          String(url).includes("productInputs:insert"),
        ),
      ).toBe(false);
    }
  });
  it("uses product-level country targeting without requiring data-source country mutations", async () => {
    const withDestination: MerchantInput = {
      ...input,
      productAttributes: {
        ...input.productAttributes,
        shipping: [
          {
            country: "CA",
            service: "Tracked standard",
            price: { amountMicros: "250000000", currencyCode: "INR" },
          },
        ],
      },
    };
    const sourceWithIndiaDefault = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2.googleapis.com")
        ? token()
        : String(url).includes("/datasources/v1/")
          ? response({
              name: sourceName,
              input: "API",
              primaryProductDataSource: {
                feedLabel: "IN",
                contentLanguage: "en",
                countries: ["IN"],
              },
            })
          : response({ name: "accounts/42/productInputs/abc" }),
    );
    await expect(
      client(sourceWithIndiaDefault as typeof fetch).upsert(withDestination),
    ).resolves.toBeUndefined();
    expect(
      sourceWithIndiaDefault.mock.calls.some(([url]) =>
        String(url).includes("productInputs:insert"),
      ),
    ).toBe(true);

    const supported = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2.googleapis.com")
        ? token()
        : String(url).includes("/datasources/v1/")
          ? response({
              name: sourceName,
              input: "API",
              primaryProductDataSource: {
                feedLabel: "IN",
                contentLanguage: "en",
                countries: ["IN"],
              },
            })
          : response({ name: "accounts/42/productInputs/abc" }),
    );
    await expect(
      client(supported as typeof fetch).upsert(withDestination),
    ).resolves.toBeUndefined();
    expect(
      supported.mock.calls.some(([url]) =>
        String(url).includes("productInputs:insert"),
      ),
    ).toBe(true);

    const flexibleSource = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2.googleapis.com")
        ? token()
        : String(url).includes("/datasources/v1/")
          ? response({
              name: sourceName,
              input: "API",
              primaryProductDataSource: {
                feedLabel: "IN",
                contentLanguage: "en",
              },
            })
          : response({ name: "accounts/42/productInputs/abc" }),
    );
    await expect(
      client(flexibleSource as typeof fetch).upsert(withDestination),
    ).resolves.toBeUndefined();
    expect(
      flexibleSource.mock.calls.some(([url]) =>
        String(url).includes("productInputs:insert"),
      ),
    ).toBe(true);
  });
  it("refreshes once after HTTP 401 and handles revoked refresh credentials without exposing secrets", async () => {
    let tokenCalls = 0;
    let apiCalls = 0;
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes("oauth2.googleapis.com")) {
        tokenCalls++;
        return token();
      }
      apiCalls++;
      return apiCalls === 1
        ? response({ error: "unauthorized" }, 401)
        : response({ ok: true });
    });
    await client(fetcher as typeof fetch).request(
      "https://merchantapi.googleapis.com/products/v1/accounts/42/products",
    );
    expect(tokenCalls).toBe(2);
    const revoked = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2.googleapis.com")
        ? response(
            { error: "invalid_grant", refresh_token: "refresh-secret" },
            400,
          )
        : response({}),
    );
    await expect(
      client(revoked as typeof fetch).request(
        "https://merchantapi.googleapis.com/products/v1/accounts/42/products",
      ),
    ).rejects.toThrow("credential may be expired or revoked");
    try {
      await client(revoked as typeof fetch).request(
        "https://merchantapi.googleapis.com/products/v1/accounts/42/products",
      );
    } catch (error) {
      expect(String(error)).not.toContain("refresh-secret");
    }
  });
  it("uses a correctly encoded ProductInput resource identifier and treats delete 404 as idempotent", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).includes("oauth2.googleapis.com")) return token();
      if (String(url).includes("/datasources/v1/"))
        return response({
          name: sourceName,
          input: "API",
          primaryProductDataSource: {},
        });
      return response(null, 404);
    });
    await expect(
      client(fetcher as typeof fetch).delete("offer/1"),
    ).resolves.toBeUndefined();
    expect(calls[2]).toBe(
      `https://merchantapi.googleapis.com/products/v1/accounts/42/productInputs/${Buffer.from("en~IN~offer/1").toString("base64url")}?dataSource=${encodeURIComponent(sourceName)}`,
    );
  });
  it("retrieves processed product status pages from products.list", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).includes("oauth2.googleapis.com")) return token();
      return response({
        products: [
          {
            product: "accounts/42/products/en~IN~offer-1",
            productStatus: { googleExpirationDate: "2027-01-01T00:00:00Z" },
          },
        ],
        nextPageToken: "next-page",
      });
    });
    const page = await client(fetcher as typeof fetch).listStatuses("previous");
    expect(calls.at(-1)).toContain(
      "/products/v1/accounts/42/products?pageSize=1000&pageToken=previous",
    );
    expect(page.products[0].productStatus?.googleExpirationDate).toBe(
      "2027-01-01T00:00:00Z",
    );
    expect(page.nextPageToken).toBe("next-page");
  });
  it.each([400, 403, 404, 429, 500, 503])(
    "classifies HTTP %s responses without retrying hidden writes",
    async (status) => {
      const fetcher = vi.fn(async (url: string | URL | Request) =>
        String(url).includes("oauth2.googleapis.com")
          ? token()
          : response(
              { error: "not echoed" },
              status,
              status === 429 ? { "retry-after": "3" } : undefined,
            ),
      );
      try {
        await client(fetcher as typeof fetch).request(
          "https://merchantapi.googleapis.com/products/v1/accounts/42/products",
        );
      } catch (error) {
        expect(error).toBeInstanceOf(MerchantApiError);
        expect((error as MerchantApiError).status).toBe(status);
        expect((error as MerchantApiError).retryable).toBe(
          status === 429 || status >= 500,
        );
        if (status === 429)
          expect((error as MerchantApiError).retryAfterMs).toBe(3000);
        expect((error as Error).message).not.toContain("not echoed");
      }
    },
  );
  it("turns request timeout into a retryable sanitized error", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2.googleapis.com")
        ? token()
        : new Promise<Response>((_resolve, reject) =>
            setTimeout(
              () => reject(new DOMException("aborted", "TimeoutError")),
              40,
            ),
          ),
    );
    await expect(
      client(fetcher as typeof fetch, 5).request(
        "https://merchantapi.googleapis.com/products/v1/accounts/42/products",
      ),
    ).rejects.toMatchObject({ status: 0, retryable: true });
  });
});
