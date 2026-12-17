/** HTTP-only VPC transport; the public URL stays canonical for links and Host. */
export async function fetchOdooVpc(
	service: Pick<Fetcher, "fetch">,
	publicUrl: string,
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const request = new Request(input, init);
	const url = new URL(request.url);
	url.protocol = "http:";
	url.port = "";
	const privateRequest = new Request(url, request);
	privateRequest.headers.set("Host", new URL(publicUrl).host);
	privateRequest.headers.set("X-Forwarded-Proto", "https");
	return service.fetch(privateRequest, { redirect: "manual" });
}
