import { afterEach, describe, expect, it, vi } from "vitest";
import { OdooClient, type OdooConfig } from "../src/odoo/client.js";
import { fetchOdooVpc } from "../src/odoo/vpc.js";
import { fakeOdoo } from "./fixtures/odoo-fetcher.js";

const config: OdooConfig = {
	url: "https://odoo.example.com",
	database: "test",
	username: "bot@example.com",
	apiKey: "test-key",
	stages: { done: 5 },
	service: fakeOdoo,
};

afterEach(() => vi.restoreAllMocks());

describe("private Odoo transport", () => {
	it("routes authentication and reads privately, but keeps public author links", async () => {
		const publicFetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("public fetch"));
		const requests: Request[] = [];
		const service = {
			fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
				requests.push(new Request(input, init));
				return Response.json({
					jsonrpc: "2.0",
					id: requests.length,
					result: requests.length === 1 ? 42 : [{ id: 7, name: "Bot" }],
				});
			}),
		};
		const client = new OdooClient({ ...config, service });
		expect(await client.resolveAuthorLink("bot@example.com")).toBe(
			'<a href="https://odoo.example.com/web#id=7&model=res.users">@Bot</a>',
		);
		expect(publicFetch).not.toHaveBeenCalled();
		expect(requests).toHaveLength(2);
		for (const request of requests) {
			expect(request.url).toBe("http://odoo.example.com/jsonrpc");
			expect(request.method).toBe("POST");
			expect(request.redirect).toBe("manual");
			expect(request.headers.get("Host")).toBe("odoo.example.com");
			expect(request.headers.get("X-Forwarded-Proto")).toBe("https");
			expect(await request.json()).toHaveProperty("params");
		}
	});

	it.each(["jsonrpc", "json2"] as const)("rejects VPC redirects under %s", async (protocol) => {
		const service = {
			fetch: vi.fn(
				async () =>
					new Response(null, {
						status: 302,
						headers: { location: "https://example.cloudflareaccess.com/login" },
					}),
			),
		};
		const client = new OdooClient({ ...config, service, protocol });
		await expect(client.getTask(1)).rejects.toThrow("Unexpected redirect through ODOO VPC service");
		expect(service.fetch).toHaveBeenCalledTimes(1);
	});

	it("preserves JSON-2 authorization and body", async () => {
		const service = {
			fetch: vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json([])),
		};
		await fetchOdooVpc(
			service,
			config.url,
			new Request(`${config.url}/json/2/res.users/search_read`, {
				method: "POST",
				headers: {
					Authorization: "Bearer test-key",
				},
				body: '{"limit":1}',
			}),
		);
		const request = service.fetch.mock.calls[0]?.[0] as Request;
		expect(request.headers.get("Authorization")).toBe("Bearer test-key");
		expect(await request.json()).toEqual({ limit: 1 });
	});

	it("fails clearly when the binding is missing", () => {
		expect(() => new OdooClient({ ...config, service: undefined as never })).toThrow(
			"Missing required ODOO VPC service binding",
		);
	});
});
