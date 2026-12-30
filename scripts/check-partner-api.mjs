// Read-only release check against public schemas. No app registration or tokens.
import assert from 'node:assert/strict';

for (const host of ['api.smartlittlecookies.com', 'api.legendsoflearning.com']) {
  const url = 'https://' + host + '/api/v3/docs/openapi';
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, url);
  const {paths, components} = await response.json();
  function operation(path, method, status, schema) {
    const op = paths['/v3' + path]?.[method];
    assert.ok(op, method + ' ' + path);
    const json = op.responses[status]?.content?.['application/json'];
    assert.equal(json?.schema?.$ref, '#/components/schemas/' + schema);
    return op;
  }
  const token = operation('/oauth2/token', 'post', 200, 'OAuth2TokenResponse');
  assert.ok(token.requestBody.content['application/x-www-form-urlencoded']);
  operation('/applications/me', 'get', 200, 'ApplicationMeResponse');
  const join = operation('/assignments/{id}/joins', 'post', 201, 'AssignmentJoinResponse');
  assert.equal(join.requestBody.content['application/json'].schema.$ref, '#/components/schemas/AssignmentJoinRequest');
  operation('/assignments/{id}', 'get', 200, 'AssignmentDetailResponse');
  const sessions = operation('/assignments/{id}/sessions', 'get', 200, 'AssignmentSessionsResponse');
  const filters = Object.fromEntries(sessions.parameters.map(p => [p.name, p.schema]));
  assert.equal(filters.application_user_id.maxLength, 255);
  assert.equal(filters.page_size.maximum, 100);
  const expected = {
    AssignmentSessionsResponse: {entries:'array',page:'integer',page_size:'integer',total_entries:'integer',total_pages:'integer'},
    OAuth2TokenResponse: {access_token:'string',token_type:'string',expires_in:'integer'},
    ApplicationMeResponse: {id:'integer'},
    AssignmentJoinRequest: {application_user_id:'string',target:'string'},
    AssignmentJoinResponse: {join_url:'string'},
    AssignmentDetailResponse: {players:'object'},
  };
  for (const [name, properties] of Object.entries(expected)) {
    for (const [key, type] of Object.entries(properties)) {
      assert.equal(components.schemas[name].properties[key]?.type, type, name + '.' + key);
    }
  }
  console.log(host, 'matches all five SDK operations');
}
