// A lab whose status feed we count only in part. Google's feed is all of Google Cloud, so we
// keep the Gemini and Vertex AI incidents; a bare "0" beside it would read as no outages at all.

export const INCIDENT_SCOPE: Partial<Record<LabId, string>> = {
  google: 'Gemini and Vertex AI only',
}
