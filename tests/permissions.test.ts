import { test } from "node:test";
import assert from "node:assert/strict";
import { roles, modules, contentModules, entryModuleByKind, permittedEntryKinds, hasContentAccess, canBrowseMedia, hasModule, canManage, canAssignRole } from "../lib/studio/permissions";
import { kindSchema } from "../lib/studio/validation";

test("the three-role hierarchy cannot be elevated through staff administration", () => {
  for (const role of roles) for (const target of roles) {
    assert.equal(canManage({role}, {role:target}), role === "super_admin");
    assert.equal(canAssignRole({role}, target), role === "super_admin");
  }
});
test("staff access is deny by default and module grants are independent", () => {
  for (const area of modules) {
    assert.equal(hasModule({role:"member"}, area), false);
    assert.equal(hasModule({role:"member",modules:[]}, area), false);
    for (const role of ["member", "admin"] as const) for (const granted of modules) assert.equal(hasModule({role,modules:[granted]}, area), area === granted);
    assert.equal(hasModule({role:"admin"}, area), false);
    assert.equal(hasModule({role:"super_admin"}, area), true);
  }
  for (const area of modules) {
    assert.equal(hasModule({role:"member",modules:["content"]}, area), false, `Legacy content must not grant ${area}`);
    assert.equal(hasModule({role:"member",modules:["unknown"]}, area), false);
  }
  assert.equal((modules as readonly string[]).includes("content"), false);
});

test("every stored entry kind has exactly one independent grant", () => {
  assert.deepEqual(Object.keys(entryModuleByKind).sort(), [...kindSchema.options].sort());
  assert.equal(new Set(Object.values(entryModuleByKind)).size, kindSchema.options.length);
  for (const kind of kindSchema.options) {
    assert.deepEqual(permittedEntryKinds({role:"member",modules:[entryModuleByKind[kind]]}), [kind]);
  }
  assert.deepEqual(permittedEntryKinds({role:"member",modules:["blogs","news"]}).sort(), ["blog","news"]);
  assert.deepEqual(permittedEntryKinds({role:"member",modules:[...contentModules]}).sort(), [...kindSchema.options].sort());
  assert.deepEqual(permittedEntryKinds({role:"admin",modules:[...contentModules]}).sort(), [...kindSchema.options].sort());
});

test("ready image selection does not grant media administration or other content", () => {
  for (const area of modules) {
    const actor = {role:"member" as const,modules:[area]};
    const editor = Object.values(entryModuleByKind).some(module => module === area);
    assert.equal(hasContentAccess(actor), editor);
    assert.equal(canBrowseMedia(actor), editor || area === "media");
    assert.equal(hasModule(actor,"media"), area === "media");
  }
  assert.deepEqual(permittedEntryKinds({role:"member",modules:["media"]}), []);
  assert.equal(canBrowseMedia({role:"member",modules:[]}), false);
  assert.equal(canBrowseMedia({role:"member",modules:["content"]}), false);
});
