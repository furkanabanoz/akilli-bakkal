import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const actions = [];
const routes = [];
const serverPages = [];
const files = readdirSync("src", { recursive: true }).filter(file => /\.tsx?$/.test(file))
  .map(file => `src/${file.replaceAll("\\", "/")}`).filter(file => !file.startsWith("src/generated/")).sort();

function directive(statements, name) {
  for (const statement of statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === name) return true;
  }
  return false;
}

for (const file of files) {
  const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const serverModule = directive(tree.statements, "use server");
  if (/\/page\.tsx?$/.test(file) && !directive(tree.statements, "use client")) serverPages.push(file);
  for (const node of tree.statements) {
    let names = [];
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause) && !node.isTypeOnly) {
      names = node.exportClause.elements.filter(item => !item.isTypeOnly).map(item => item.name.text);
    } else if (node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isFunctionDeclaration(node) && node.name) names = [node.name.text];
      if (ts.isVariableStatement(node)) names = node.declarationList.declarations.map(item => item.name.getText(tree));
    }
    if (serverModule) for (const name of names) actions.push({ file, name });
    if (/\/route\.tsx?$/.test(file)) for (const name of names) if (methods.has(name)) routes.push({ file, name });
  }
  function visit(node) {
    if (ts.isFunctionLike(node) && node.body && ts.isBlock(node.body) && directive(node.body.statements, "use server")) {
      actions.push({ file, name: node.name?.getText(tree) ?? `inline:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}` });
    }
    ts.forEachChild(node, visit);
  }
  if (!serverModule) visit(tree);
}

const link = file => `[${file}](<${file}>)`;
const rows = records => [...Map.groupBy(records, record => record.file)]
  .map(([file, entries]) => `| ${link(file)} | ${entries.map(entry => "`" + entry.name + "`").join(", ")} |`).join("\n");
const sections = [
  "# Sunucu erişim envanteri",
  "TypeScript AST üzerinden üretilir: `node scripts/security-inventory.mjs --write`. Sayımlar proje tarafından açıkça sunulan işlemlerdir; otomatik HEAD/OPTIONS ayrı işlem sayılmaz. Envanter kapsamı dinamik test kapsamı değildir.",
  `## Server Actions (${actions.length})\n\n| Kaynak | İşlemler |\n|---|---|\n${rows(actions)}`,
  `## HTTP işleyicileri (${routes.length} yöntem, ${new Set(routes.map(route => route.file)).size} rota)\n\n| Kaynak | Yöntem |\n|---|---|\n${rows(routes)}`,
  `## Sunucu sayfaları (${serverPages.length}, ayrı okuma yüzeyi)\n\n${serverPages.map(file => "- " + link(file)).join("\n")}`,
  "## Dosya ve yönetim sınırı\n\nCSV içe aktarma ve şablon indirme istemcide ayrıştırılır; yazma `importProducts` ile yapılır. Ekstre, mizan, defter, sayım ve rapor CSV çıkışları HTTP listesindedir. [Reset](scripts/production-data-reset.ts), [şifreli yedek](scripts/backup-database.ts), [restore doğrulaması](scripts/verify-backup-restore.ts) ve [saklama](scripts/backup-retention.ts) operatör komutlarıdır, HTTP üzerinden çağrılmaz. NextAuth giriş, çıkış, oturum ve CSRF alt işlemleri aynı dinamik GET/POST işleyicisindedir.",
];
const output = sections.join("\n\n") + "\n";
const report = "RELEASE_ACCESS_INVENTORY.md";
if (process.argv.includes("--write")) writeFileSync(report, output);
else if (readFileSync(report, "utf8").replaceAll("\r\n", "\n") !== output) {
  throw new Error("Security inventory changed. Regenerate and review it.");
}
console.log(JSON.stringify({ actions: actions.length, routeMethods: routes.length, routeFiles: new Set(routes.map(route => route.file)).size, serverPages: serverPages.length }));
