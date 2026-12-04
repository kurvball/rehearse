# Calls for organization-members.ts: the administrator's member directory and member profiles.
# Needs the repository's seed: one organization, its owner, and the administrator, creator and member.
# Sent as {{owner}}, {{administrator}}, {{creator}} or {{member}}; a call with no Authorization is nobody's.

# The owner sees every member, and the directory is never cached
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.items" count == 4
jsonpath "$.items[*].email" includes "creator@kurvball.test"
jsonpath "$.nextCursor" == null

# The administrator sees the same directory
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{administrator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 200
[Asserts]
jsonpath "$.items" count == 4

# A creator isn't told the directory exists
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{creator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

# A member isn't told the directory exists
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{member}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

# Nobody is refused
GET {{api}}/v1/organizations/{{organization}}/members
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 401
[Asserts]
jsonpath "$.error.code" == "unauthorized"

# A token no one was given is refused
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer not.a.token
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 401
[Asserts]
jsonpath "$.error.code" == "unauthorized"

# An old desktop is asked to update first
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{oldClient}}
x-kurvball-organization-id: {{organization}}
HTTP 426
[Asserts]
jsonpath "$.error.code" == "update_required"

# Another organization's directory stays hidden, even from the owner
GET {{api}}/v1/organizations/01990fdc-0000-7000-8000-00000000ffff/members
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

# A page of two leaves a cursor for the rest
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
[Query]
limit: 2
HTTP 200
[Captures]
afterName: jsonpath "$.nextCursor.beforeName"
afterMembership: jsonpath "$.nextCursor.beforeMembershipId"
[Asserts]
jsonpath "$.items" count == 2
jsonpath "$.nextCursor.beforeName" isString

# The next page starts after the cursor
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
[Query]
limit: 2
beforeName: {{afterName}}
beforeMembershipId: {{afterMembership}}
HTTP 200
[Asserts]
jsonpath "$.items" count == 2
jsonpath "$.items[0].displayName" != "{{afterName}}"
jsonpath "$.nextCursor" == null

# A limit of nought is refused
GET {{api}}/v1/organizations/{{organization}}/members?limit=0
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "invalid_request"

# Half a cursor is refused
GET {{api}}/v1/organizations/{{organization}}/members?beforeName=Dogfood
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "invalid_request"

# Changing a member's title needs an accepted re-authentication first
PATCH {{api}}/v1/organizations/{{organization}}/members/{{creator_membershipId}}/profile
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
{"schemaVersion": 1, "title": "Research lead", "department": null, "expectedVersion": null, "proofId": "01990fdc-0000-7000-8000-0000000e0001"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "conflict"

# A creator can't change anyone's title
PATCH {{api}}/v1/organizations/{{organization}}/members/{{member_membershipId}}/profile
Authorization: Bearer {{creator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
{"schemaVersion": 1, "title": "Research lead", "department": null, "expectedVersion": null, "proofId": "01990fdc-0000-7000-8000-0000000e0002"}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

# A title change with a field it doesn't know is refused
PATCH {{api}}/v1/organizations/{{organization}}/members/{{creator_membershipId}}/profile
Authorization: Bearer {{owner}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
{"schemaVersion": 1, "title": "Research lead", "department": null, "expectedVersion": null, "proofId": "01990fdc-0000-7000-8000-0000000e0003", "role": "owner"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "invalid_request"
