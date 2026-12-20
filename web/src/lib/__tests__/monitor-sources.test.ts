import { afterEach, expect, it, vi } from "vitest";
import { fetchBySources } from "../monitor-sources";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function setup(origin = "https://read.example/", key = "separate") {
  vi.stubEnv("TWITTERAPI_KEY", "legacy");
  vi.stubEnv("X_SEARCH_ORIGIN", origin);
  vi.stubEnv("X_SEARCH_KEY", key);
  const request = vi.fn().mockResolvedValue(Response.json({ tweets: [] }));
  vi.stubGlobal("fetch", request);
  return request;
}

it("only pays for one explicit Twitter source, even with malformed client input", async () => {
  const request = setup();
  request.mockResolvedValueOnce(Response.json({
    tweets: [{ id: "123", text: "news", url: "https://x.com/a/status/123",
      createdAt: new Date().toISOString(), likeCount: 10 }],
  }));
  const result = await fetchBySources("中文 & AI", ["twitter", "twitter", "unknown" as never]);
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(new URL(url).origin).toBe("https://read.example");
  expect(new URL(url).pathname).toBe("/twitter/tweet/advanced_search");
  expect(new URL(url).searchParams.get("query")).toBe("中文 & AI");
  expect(init).toMatchObject({
    headers: { "X-API-Key": "separate" }, redirect: "error", next: { revalidate: 120 },
  });
  expect(result).toMatchObject([{ source: "twitter", sourceId: "123", scoreHint: 4 }]);
});

it.each([["https://read.example", ""], ["", "key"], ["http://read.example", "key"]])(
  "skips partial or insecure settings (%s)", async (origin, key) => {
    const request = setup(origin, key);
    expect(await fetchBySources("ai", ["twitter"])).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  },
);

it("keeps legacy credentials on the original host and tolerates 410", async () => {
  const request = setup("", "");
  request.mockResolvedValueOnce(new Response(null, { status: 410 }));
  expect(await fetchBySources("ai", ["twitter"])).toEqual([]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(new URL(request.mock.calls[0][0]).host).toBe("api.twitterapi.io");
  expect(request.mock.calls[0][1].headers["X-API-Key"]).toBe("legacy");
});
