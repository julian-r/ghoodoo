// A fake binding with a spy target that preserves the legacy test request shape.
export const fakeFetch = {
	async fetch(_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> {
		throw new Error("Unmocked Odoo request");
	},
};

export const fakeOdoo = {
	async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
		const request = new Request(input, init);
		return fakeFetch.fetch(request.url, {
			method: request.method,
			headers: request.headers,
			redirect: request.redirect,
			body: request.method === "GET" ? undefined : await request.text(),
		});
	},
} as Fetcher;
