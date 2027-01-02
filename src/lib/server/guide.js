export const apiGuide = (baseUrl) => `# NetMap API

NetMap is a private map of the people its owner knows. Each person has a name, a Markdown bio, a photo, and one or more locations with a connection explaining why that place matters (Hometown, Work, ...). This API can do everything the website can.

## Authentication

Send the owner's key with every request: \`Authorization: Bearer nm_...\`
Keys are created and revoked on the website under "API keys". Check that yours works with \`GET ${baseUrl}/me\`.
Keep the key secret. It only ever gives access to its owner's people. Limit: 120 requests per minute.

## Rules for agents

1. To change or delete someone, first find their id with \`GET /people?q=name\`.
2. Deleting is permanent. Confirm with the owner first unless they clearly asked for it.
3. Prefer \`place\` over coordinates, and check the returned \`label\`: the best match is chosen automatically. If a name is ambiguous, look at \`GET /places?q=\` first.
4. Only save what the owner told you or asked you to look up. Do not invent details.

## Endpoints

Base URL: \`${baseUrl}\`

| Method and path | What it does |
|---|---|
| GET /me | Check the key; returns its label and the number of people |
| GET /people?q=&limit=&offset= | List or search. Every word in \`q\` must match the name, bio, a location or a connection. \`limit\` defaults to 100 (max 500) |
| POST /people | Add one person, or up to 50 with \`{"people": [...]}\` (all are saved, or none) |
| GET /people/{id} | Get one person |
| PATCH /people/{id} | Change only the fields you send. \`locations\` replaces the whole list |
| DELETE /people/{id} | Delete a person with their locations and photo. Returns what was deleted |
| POST /people/{id}/locations | Add one location, or several with \`{"locations": [...]}\` |
| PATCH /people/{id}/locations/{locationId} | Change one location |
| DELETE /people/{id}/locations/{locationId} | Remove one location |
| PUT /people/{id}/photo | Set the photo. The body is the image file itself (JPEG, PNG or WebP, up to 4 MB) |
| DELETE /people/{id}/photo | Remove the photo |
| GET /places?q= | Search places by name; returns up to 5 matches with coordinates |

## Fields

Person: \`first_name\` (required), \`last_name\`, \`bio\` (Markdown, up to 5000 characters), \`locations\` (at least one when adding).

Location: \`connection\` (required, up to 50 characters) plus either
- \`place\`: a name to look up, such as "Paris, France" or "Stanford University", optionally with your own \`label\`; or
- \`label\`, \`latitude\` and \`longitude\`.

Optional \`is_current\` (boolean) marks one existing connection as current. Setting it to true clears the previous choice. Only set it on explicit instructions. When replacing all locations, include the flag to retain it.

Usual connections: Hometown, Home, Work, College, Grad School, School, Family, Travel, Other. Any other short text works too.

## Examples

Add a person:

\`\`\`bash
curl -X POST ${baseUrl}/people \\
  -H "Authorization: Bearer $NETMAP_API_KEY" -H "Content-Type: application/json" \\
  -d '{"first_name": "Ana", "last_name": "Silva", "bio": "Met at a conference.", "locations": [{"place": "São Paulo, Brazil", "connection": "Hometown"}, {"place": "Paris, France", "connection": "Work"}]}'
\`\`\`

Change only the bio:

\`\`\`bash
curl -X PATCH ${baseUrl}/people/PERSON_ID \\
  -H "Authorization: Bearer $NETMAP_API_KEY" -H "Content-Type: application/json" \\
  -d '{"bio": "Now works on robots."}'
\`\`\`

Set a photo:

\`\`\`bash
curl -X PUT ${baseUrl}/people/PERSON_ID/photo \\
  -H "Authorization: Bearer $NETMAP_API_KEY" --data-binary @photo.jpg
\`\`\`

## Errors

Errors look like \`{"error": "what went wrong and how to fix it", "code": "..."}\`.

| Status | Code | Meaning |
|---|---|---|
| 400 | INVALID_INPUT | Fix the field named in the message |
| 401 | UNAUTHORIZED | The key is missing, wrong or revoked |
| 404 | NOT_FOUND | No such person or location |
| 409 | DUPLICATE | Someone with that name exists; see \`existing\`. Update them instead, or resend with \`"allow_duplicates": true\` if it is a different person |
| 413 | TOO_LARGE | The body is over 1 MB, or 4 MB for photos |
| 422 | PLACE_NOT_FOUND | Use a simpler place name or send coordinates |
| 429 | RATE_LIMITED | Wait a minute |
| 502 | PLACE_LOOKUP_FAILED | The lookup service is down; retry or send coordinates |

If a request to add someone times out, just send it again: the duplicate check prevents adding them twice.
`;
