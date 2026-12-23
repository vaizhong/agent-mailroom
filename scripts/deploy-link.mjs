const repo = process.argv[2]?.replace(/\/$/, "").replace(/\.git$/, "");
if (
  !/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/.test(repo ?? "") ||
  ["..", "."].includes(repo.split("/").pop())
) {
  console.error(
    "Usage: node scripts/deploy-link.mjs https://github.com/OWNER/REPOSITORY",
  );
  process.exit(1);
}
const host = "https://deploy.workers.cloudflare.com/";
console.log(
  "[![Deploy to Cloudflare](" +
    host +
    "button)](" +
    host +
    "?url=" +
    repo +
    ")",
);
