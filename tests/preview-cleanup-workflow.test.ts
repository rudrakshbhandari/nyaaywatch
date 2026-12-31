import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(".github/workflows/preview-cleanup.yml", "utf8");
const reconcileWorkflow = readFileSync(".github/workflows/preview-reconcile.yml", "utf8");
const buildWorkflow = readFileSync(".github/workflows/azure-preview-build.yml", "utf8");
const deployWorkflow = readFileSync(".github/workflows/azure-preview-deploy.yml", "utf8");

function stepBody(name: string, source = workflow): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(
    new RegExp(`- name: ${escapedName}\\n([\\s\\S]*?)(?=\\n      - name:|\\n?$)`),
  );

  if (!match) {
    throw new Error(`Could not find workflow step: ${name}`);
  }

  return match[1];
}

describe("preview cleanup workflow", () => {
  it("does not request cloud credentials on pull request close", () => {
    expect(workflow).not.toContain("id-token: write");
    expect(workflow).not.toContain("aws-actions/");
    expect(workflow).not.toContain("azure/login");
  });

  it("marks a closed PR preview comment without cloud access", () => {
    expect(stepBody("Mark preview comment closed")).not.toContain("if:");
  });

  it("builds PR images without Azure credentials or OIDC access", () => {
    expect(buildWorkflow).toContain("pull_request:");
    expect(buildWorkflow).toContain("contents: read");
    expect(buildWorkflow).not.toContain("id-token: write");
    expect(buildWorkflow).not.toContain("secrets.");
    expect(buildWorkflow).toContain("persist-credentials: false");
    expect(buildWorkflow).toContain("actions/upload-artifact@");
  });

  it("deploys only validated same-repository PR artifacts from the trusted workflow", () => {
    expect(deployWorkflow).toContain("workflow_run:");
    expect(deployWorkflow).toContain("run.data.head_repository?.full_name");
    expect(deployWorkflow).toContain("current.data.state !== \"open\"");
    expect(deployWorkflow).toContain("current.data.head.sha !== pull.head.sha");
    const download = deployWorkflow.indexOf("Download image artifact from build run");
    const revalidate = deployWorkflow.indexOf("Revalidate pull request head before Azure access");
    const login = deployWorkflow.indexOf("Log in to Azure using the preview-only identity");
    expect(download).toBeGreaterThanOrEqual(0);
    expect(revalidate).toBeGreaterThan(download);
    expect(login).toBeGreaterThan(revalidate);
    expect(deployWorkflow).toContain("cancel-in-progress: false");
    expect(buildWorkflow).toContain("group: azure-preview-build-pr-");
    expect(buildWorkflow).toContain("cancel-in-progress: true");
    expect(deployWorkflow).not.toContain("actions/checkout@");
  });

  it("reconciles closed previews from a scheduled trusted workflow", () => {
    expect(reconcileWorkflow).toContain("schedule:");
    expect(reconcileWorkflow).toContain("AZURE_PREVIEW_CLIENT_ID");
    expect(reconcileWorkflow).toContain("az containerapp delete");
    expect(reconcileWorkflow).toContain("az acr repository list");
    expect(reconcileWorkflow).toContain("az acr repository delete");
    expect(reconcileWorkflow).not.toContain("pull_request:");
  });

  it("fails reconciliation when registry tags cannot be listed", () => {
    const step = stepBody("Retry deletion of registry images for closed pull requests", reconcileWorkflow);
    const script = step.split("run: |\n")[1];
    expect(script).toBeTruthy();

    const result = spawnSync("bash", ["-e", "-c", `
      az() {
        case "$1 $2 $3" in
          "acr repository list") echo nyaaywatch ;;
          "acr repository show-tags") return 42 ;;
          *) return 1 ;;
        esac
      }
      ${script}
    `], { env: { PATH: "/usr/bin:/bin", AZURE_CONTAINER_REGISTRY: "test", OPEN_PR_NUMBERS: "" } });

    expect(result.status).toBe(42);
  });
});
