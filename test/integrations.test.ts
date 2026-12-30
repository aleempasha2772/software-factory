import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { buildMap } from "../src/kg/build.js";
import { listFiles } from "../src/scan/files.js";
import { readWeb } from "../src/scan/readers/web.js";
import { scanProject } from "../src/scan/scan.js";
import { sampleProject } from "./fixtures/sample.js";

let root: string;
beforeEach(() => { root = sampleProject(); });
const put = (path: string, body: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};
const J = "order-service/src/main/java/com/x";
async function callsOf(name: string) {
  const map = await buildMap(root, listFiles(root));
  return { links: map.links.filter((l) => l.kind === "calls" && l.from.endsWith(name)).map((l) => `${l.to} ${l.status}`), unclear: map.unclear.filter((u) => u.includes(name)) };
}
const routes = (file: string, code: string) => readWeb(file, code).routes.map((r) => `${r.verb} ${r.path}`);
const calls = (file: string, code: string) => readWeb(file, code).calls.map((c) => `${c.verb} ${c.url}`);

test("RestTemplate, WebClient and RestClient calls are followed", async () => {
  put(`${J}/Gateway.java`, `package com.x;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.reactive.function.client.WebClient;
class Gateway {
  private static final String CLAIMS = "http://claim-service";
  RestTemplate restTemplate; WebClient client;
  void a(String id) { restTemplate.getForObject(CLAIMS + "/claims/" + id, String.class); }
  void b() { client.post().uri("https://api.pay.example/v1/charge?x=1").retrieve(); }
  void c() { restTemplate.exchange(settings.url() + "/other", HttpMethod.PUT, null, String.class); }
  void d(java.util.Map<String, String> map) { map.put("k", "v"); }
}`);
  const { links, unclear } = await callsOf("Gateway");
  expect(links).toEqual(["claim-service:GET /claims/{} exact", "service:api.pay.example exact"]);
  expect(unclear).toHaveLength(1);
  expect(unclear[0]).toMatch(/Gateway\.java line 9: PUT \/other goes to an address from settings/);
});
test("a login inside a web address never reaches the map", async () => {
  put(`${J}/Gateway.java`, 'package com.x; import org.springframework.web.client.RestTemplate; class Gateway { RestTemplate rest; void a() { rest.getForObject("http://bob:hunter2@pay.example/x", String.class); } }');
  const map = await buildMap(root, listFiles(root));
  expect(JSON.stringify(map)).not.toContain("hunter2");
  expect(map.items.map((i) => i.id)).toContain("service:pay.example");
});
test("a Feign client for a service outside the project is outbound", async () => {
  put(`${J}/PayClient.java`, 'package com.x; @FeignClient("pay-service") interface PayClient { @PostMapping("/pay") void pay(); }');
  expect((await callsOf("PayClient")).links).toEqual(["service:pay-service exact"]);
});
test("a page that calls an API of the project is linked", async () => {
  put("web/src/orders.ts", "export const load = (id: string) => fetch(`/orders/${id}`);");
  expect((await callsOf("orders.ts")).links).toEqual(["order-service:GET /orders/{} guess"]);
});
test("JavaScript and TypeScript APIs and calls are found", () => {
  expect(routes("a.js", 'router.get("/users/:id", auth, show);\n// app.get("/old", x);\napp.post(\n  "/users", add);\nmap.get("/no", 1); app.get("title");')).toEqual(["GET /users/{}", "POST /users"]);
  expect(routes("a.ts", '@Controller("cats") class C { @Get() all() {} @Delete(":id") remove() {} }')).toEqual(["GET /cats", "DELETE /cats/{}"]);
  expect(routes("web/app/(shop)/api/cart/[id]/route.ts", "export async function GET() {}")).toEqual(["GET /api/cart/{}"]);
  expect(calls("a.ts", 'axios.post("https://x.example/a"); fetch("/api/b", { method: "DELETE" }); cache.fetch("k/v"); this.http.get<User[]>("api/users");'))
    .toEqual(["POST https://x.example/a", "DELETE ?/api/b", "GET ?/api/users"]);
});
test("the same uncertain path in two files stays two APIs", async () => {
  put("api/users.py", '@router.get("/")\ndef a(): ...');
  put("api/items.py", '@router.get("/")\ndef a(): ...');
  const map = await buildMap(root, listFiles(root));
  expect(map.items.filter((i) => i.name === "GET /").map((i) => i.path)).toEqual(["api/items.py", "api/users.py"]);
});
test("Python APIs and calls are found", () => {
  expect(routes("a.py", 'bp = Blueprint("a", __name__, url_prefix="/shop")\n@bp.route("/pay", methods=["GET", "POST"])\ndef pay(): ...')).toEqual(["GET /shop/pay", "POST /shop/pay"]);
  expect(routes("b.py", '@app.get("/items/{item_id}")\ndef a(): ...\n# @app.get("/old")')).toEqual(["GET /items/{}"]);
  expect(routes("shop/urls.py", 'urlpatterns = [path("a/<int:id>/", views.a), path("b/", include("b.urls"))]')).toEqual(["ANY /a/{}"]);
  expect(calls("c.py", 'requests.get("https://x.example/a")')).toEqual(["GET https://x.example/a"]);
});
test("integrations.md shows what comes in, what goes out and who depends on whom", async () => {
  put(`${J}/PayClient.java`, 'package com.x; @FeignClient("pay-service") interface PayClient { @PostMapping("/pay") void pay(); }');
  await scanProject(root);
  const doc = readFileSync(join(root, ".software-factory/integrations.md"), "utf8");
  expect(doc).toContain("| order-service | 2 | claim-service, pay-service | claim-service |"); // claim-service reads the topic of order-service
  expect(doc).toMatch(/### claim-service\n\n- `GET \/claims\/\{\}` \(`claim-service.*:3`\)\n- Listens to topic `orders`/);
  expect(doc).toContain("| order-service | pay-service (outside this project) |");
  expect(doc).toContain("| order-service | topic `orders` |");
  expect(doc).toContain("- Table `ORDERS`, from `Order` in order-service");
});
test("team notes are created once and never changed", async () => {
  await scanProject(root);
  const notes = join(root, ".software-factory/team-notes.md");
  expect(readFileSync(notes, "utf8")).toContain("## Past decisions");
  writeFileSync(notes, "ours");
  await scanProject(root);
  expect(readFileSync(notes, "utf8")).toBe("ours");
});
