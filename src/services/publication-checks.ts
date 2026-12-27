import type { ArtifactRecord, RunRecord } from "../storage/postgres.js";

export function assertPublishableRun(
  inspection: { run: RunRecord; artifacts: ArtifactRecord[] },
  rawArtifactType: string,
  candidateArtifactType: string,
) {
  if (inspection.run.status !== "completed") {
    throw new Error(`Run ${inspection.run.id} is not ready to publish. Current status: ${inspection.run.status}.`);
  }

  if (inspection.run.qualityState === "partial") {
    throw new Error(`Run ${inspection.run.id} is incomplete and cannot be published.`);
  }

  requireArtifact(inspection.artifacts, rawArtifactType);
  requireArtifact(inspection.artifacts, candidateArtifactType);
}

export function requireArtifact(artifacts: ArtifactRecord[], artifactType: string): ArtifactRecord {
  const artifact = artifacts.find((item) => item.artifactType === artifactType);
  if (!artifact) {
    throw new Error(`Run is missing required artifact: ${artifactType}.`);
  }

  return artifact;
}
