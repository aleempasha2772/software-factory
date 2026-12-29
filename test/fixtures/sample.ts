import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const J = "src/main/java/com/x";
const FILES: Record<string, string> = {
  "order-service/pom.xml": "<project><parent><artifactId>spring-boot-starter-parent</artifactId></parent><dependency>spring-kafka</dependency></project>",
  "order-service/src/main/resources/application.yml": "spring:\n  application:\n    name: order-service\n",
  [`order-service/${J}/OrderController.java`]: `package com.x;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/orders")
public class OrderController {
  private final OrderService service;
  private static final String PASSWORD = "hunter2";
  public OrderController(OrderService service) { this.service = service; }
  @GetMapping("/{id}") public OrderDto get(@PathVariable String id) { return service.find(id); }
  @PostMapping public void add() {}
  @GetMapping(Paths.LIST) public void list() {}
}`,
  [`order-service/${J}/OrderService.java`]: `package com.x;
@Service class OrderService {
  private final OrderRepository repo; private final ClaimClient claims; private final KafkaTemplate<String, String> kafkaTemplate;
  OrderService(OrderRepository repo, ClaimClient claims, KafkaTemplate<String, String> k) { this.repo = repo; this.claims = claims; this.kafkaTemplate = k; }
  OrderDto find(String id) { claims.claim(id); kafkaTemplate.send("orders", id); return null; }
}`,
  [`order-service/${J}/OrderRepository.java`]: `package com.x;\ninterface OrderRepository extends JpaRepository<Order, Long> {}`,
  [`order-service/${J}/Order.java`]: `package com.x;\n@Entity @Table(name = "ORDERS") class Order { enum Status { OPEN } }`,
  [`order-service/${J}/OrderDto.java`]: `package com.x;\nrecord OrderDto(String id) {}`,
  [`order-service/${J}/ClaimClient.java`]: `package com.x;\n@FeignClient(name = "claim-service")\ninterface ClaimClient { @GetMapping("/claims/{claimId}") String claim(@PathVariable String claimId); }`,
  "claim-service/pom.xml": "<project>spring-boot</project>",
  "claim-service/src/main/resources/application.properties": "spring.application.name=claim-service\n",
  "claim-service/src/main/java/com/y/ClaimController.java": `package com.y;\n@RestController class ClaimController {\n  @RequestMapping(value = "/claims/{id}", method = RequestMethod.GET) String one() { return ""; }\n  @KafkaListener(topics = "orders") void on(String m) {}\n}`,
  ".env": "TOKEN=abc",
  "web/package.json": '{"dependencies":{"react":"19.0.0"}}',
};

export function sampleProject(): string {
  const root = mkdtempSync(join(tmpdir(), "evsf-"));
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const git = (...a: string[]) => execFileSync("git", a, { cwd: root });
  git("init", "-q"); git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start");
  return root;
}
