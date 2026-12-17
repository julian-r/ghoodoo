import { OdooClient } from "../src/odoo/client.js";
import { fetchOdooVpc } from "../src/odoo/vpc.js";

interface ProbeEnv {
	ODOO: Fetcher;
	ODOO_URL: string;
	ODOO_DATABASE: string;
	ODOO_USERNAME: string;
	ODOO_API_KEY: string;
}

// A separate remote preview entry point: no webhook, queues, or write operations.
export default {
	async fetch(request: Request, env: ProbeEnv): Promise<Response> {
		if (request.method !== "GET" || new URL(request.url).pathname !== "/probe") {
			return new Response("Not found", { status: 404 });
		}
		if (
			!env.ODOO ||
			!env.ODOO_API_KEY ||
			!env.ODOO_URL ||
			!env.ODOO_DATABASE ||
			!env.ODOO_USERNAME
		) {
			return Response.json(
				{ error: "Missing probe binding or Odoo configuration" },
				{ status: 500 },
			);
		}
		try {
			const health = await fetchOdooVpc(env.ODOO, env.ODOO_URL, `${env.ODOO_URL}/web/health`);
			if (!health.ok)
				throw new Error(`Health returned HTTP ${health.status}; redirects are not accepted`);
			const client = new OdooClient({
				url: env.ODOO_URL,
				database: env.ODOO_DATABASE,
				username: env.ODOO_USERNAME,
				apiKey: env.ODOO_API_KEY,
				stages: { done: 0 },
				service: env.ODOO,
			});
			// Proves the exact deployed JSON-RPC transport and a harmless authenticated read.
			await client.getUserByEmail(env.ODOO_USERNAME);
			return Response.json({ health: health.status, authenticatedRead: "ok" });
		} catch {
			// Do not return or log upstream bodies, identities, or secrets.
			return Response.json({ error: "Private Odoo probe failed" }, { status: 502 });
		}
	},
} satisfies ExportedHandler<ProbeEnv>;
