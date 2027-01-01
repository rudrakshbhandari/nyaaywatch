import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflows = [
  {
    name: "ops watchdog",
    source: readFileSync(".github/workflows/ops-watchdog.yml", "utf8"),
    privilegedStep: "Run public alpha ops sweep",
    command: "npm run --silent ops:verify-public-alpha",
    stepCredentials: ["OPERATOR_API_TOKEN: ${{ secrets.AZURE_OPERATOR_API_TOKEN }}"],
  },
  {
    name: "NJDG outreach",
    source: readFileSync(".github/workflows/njdg-missing-zero-outreach.yml", "utf8"),
    privilegedStep: "Send cadence-limited NJDG outreach when missing monthly movement persists",
    command: "npm run --silent ops:njdg-missing-zero-outreach",
    stepCredentials: [
      "AZURE_COMMUNICATION_CONNECTION_STRING: ${{ secrets.AZURE_COMMUNICATION_CONNECTION_STRING }}",
      "NJDG_OUTREACH_SENDER: ${{ vars.NJDG_OUTREACH_SENDER }}",
      "NJDG_OUTREACH_TO: ${{ secrets.NJDG_OUTREACH_TO }}",
      "NJDG_OUTREACH_REPLY_TO: ${{ secrets.NJDG_OUTREACH_REPLY_TO }}",
    ],
  },
];

function stepBody(workflow: string, name: string): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = workflow.match(
    new RegExp(`- name: ${escapedName}\\n([\\s\\S]*?)(?=\\n      - name:|\\n?$)`),
  );

  if (!match) {
    throw new Error(`Could not find workflow step: ${name}`);
  }

  return match[1];
}

function occurrenceCount(source: string, value: string): number {
  return source.split(value).length - 1;
}

describe("privileged workflow trust boundaries", () => {
  for (const workflow of workflows) {
    it(`${workflow.name} accepts scheduled runs and main-only manual dispatches`, () => {
      expect(workflow.source).toContain("schedule:");
      expect(workflow.source).toContain("workflow_dispatch:");
      expect(workflow.source).toContain(
        "if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')",
      );
      expect(workflow.source).toContain("environment: production");
    });

    it(`${workflow.name} checks out the trusted event commit without persisted credentials`, () => {
      const checkout = stepBody(workflow.source, "Checkout repository");

      expect(checkout).toContain("ref: ${{ github.sha }}");
      expect(checkout).toContain("persist-credentials: false");
    });

    it(`${workflow.name} installs locked dependencies without lifecycle scripts before credentials`, () => {
      const installIndex = workflow.source.indexOf("npm ci --ignore-scripts");
      const firstCredentialIndex = workflow.source.indexOf("${{ secrets.");

      expect(installIndex).toBeGreaterThan(-1);
      expect(firstCredentialIndex).toBeGreaterThan(installIndex);
    });

    it(`${workflow.name} exposes operational credentials only to its privileged step`, () => {
      const jobEnvironment = workflow.source.split("    steps:")[0];
      const privilegedStep = stepBody(workflow.source, workflow.privilegedStep);

      expect(jobEnvironment).not.toContain("${{ secrets.");
      for (const credential of workflow.stepCredentials) {
        expect(occurrenceCount(workflow.source, credential)).toBe(1);
        expect(privilegedStep).toContain(credential);
      }
      expect(privilegedStep).toContain(workflow.command);
    });
  }
});
