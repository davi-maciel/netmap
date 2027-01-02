import test from "node:test"
import assert from "node:assert/strict"
import { indexPeople, searchPeople } from "../src/lib/peopleSearch.mjs"

const people = [
  { first_name: "Ana", last_name: "Díaz", bio: "**College:** MIT\n**Work:** McKinsey, New York" },
  { first_name: "Mackenzie", last_name: "Li", bio: null },
  { first_name: "Mo", last_name: "Lee", bio: "Mackenzie University, Boston" },
]
const index = indexPeople(people)
const names = query => searchPeople(index, query).map(match => match.person.first_name)

test("exact names, then direct bio matches, then sound-alikes", () => {
  assert.deepEqual(names("mackenzie"), ["Mackenzie", "Mo", "Ana"])
  assert.deepEqual(names("McKinsey"), ["Ana", "Mackenzie", "Mo"])
  assert.equal(searchPeople(index, "mackenzie")[2].snippet, "…McKinsey, New York")
})
test("mixed name and bio terms work in any order with accents and typos", () => {
  assert.deepEqual(names("mckisney DIAZ"), ["Ana"])
  assert.deepEqual(names("  ana  mckinsy "), ["Ana"])
  assert.deepEqual(names("york new"), ["Ana"])
  assert.deepEqual(names("ana boston"), [])
})
test("short terms and empty searches avoid fuzzy noise", () => {
  assert.deepEqual(names("mit"), ["Ana"])
  assert.deepEqual(names("mat"), [])
  assert.deepEqual(names("  "), [])
  assert.deepEqual(names(".*"), [])
})
