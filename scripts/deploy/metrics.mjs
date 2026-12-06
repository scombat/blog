// Real-traffic error counts per Worker version, from the GraphQL Analytics
// API (token permission "Account Analytics Read"). Best effort: synthetic
// traffic remains the primary signal when the API has no data yet.

const ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";

const QUERY = `
query ($account: String!, $script: String!, $since: Time!, $until: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(
        limit: 100
        filter: { scriptName: $script, datetime_geq: $since, datetime_leq: $until }
      ) {
        sum { requests errors }
        dimensions { scriptVersion }
      }
    }
  }
}`;

/** Sums the rows by version id. */
export function byVersion(rows) {
  const tallies = new Map();
  for (const row of rows ?? []) {
    const id = row.dimensions?.scriptVersion;
    if (!id) continue;
    const previous = tallies.get(id) ?? { requests: 0, errors: 0 };
    tallies.set(id, {
      requests: previous.requests + (row.sum?.requests ?? 0),
      errors: previous.errors + (row.sum?.errors ?? 0),
    });
  }
  return tallies;
}

export async function versionMetrics({
  accountId,
  token,
  script,
  since,
  until,
}) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: QUERY,
      variables: {
        account: accountId,
        script,
        since: since.toISOString(),
        until: until.toISOString(),
      },
    }),
  });
  const body = await response.json();
  if (!response.ok || body.errors?.length) {
    throw new Error(
      `GraphQL Analytics: ${JSON.stringify(body.errors ?? response.status)}`,
    );
  }
  return byVersion(
    body.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive,
  );
}
