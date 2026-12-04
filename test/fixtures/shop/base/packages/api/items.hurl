# Calls for the shop's API. Needs the stocked world.

# The shop says it is up
GET {{api}}/health
HTTP 200

# The shop names itself
GET {{api}}/about
HTTP 200
[Asserts]
jsonpath "$.name" == "Shop"

# The legacy ping answers
GET {{api}}/ping
HTTP 200

# The owner sees every item
GET {{api}}/items
Authorization: Bearer {{owner}}
HTTP 200
[Asserts]
jsonpath "$.items" count == 3

# A member isn't told the admin page exists
GET {{api}}/admin
Authorization: Bearer {{member}}
HTTP 404

# The count is right
GET {{api}}/items/count
Authorization: Bearer {{owner}}
HTTP 200
[Asserts]
jsonpath "$.count" == 3

# Nobody is let in without a token
GET {{api}}/items
HTTP 401
