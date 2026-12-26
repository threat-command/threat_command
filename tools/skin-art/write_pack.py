import json, os, sys
# Writes the Sabre pilot unit pack's JSON files (stableJson style: 2-space indent, one trailing newline).
out = sys.argv[1]
def w(path, value):
    p = os.path.join(out, path); os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w').write(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
FACTION = 'u2050.FactionArgent'
w('pack.json', {"schema": "gen.pack/0", "id": "u2050.argent-pilot", "kind": "unit", "version": "0.1.0", "dependencies": [],
                "generator": {"name": "skin-art pilot (Nano Banana + Trellis-2 + Blender)", "version": "0.1.0"}})
w('units.json', {"schema": "gen.units/0",
  "factions": [{"id": FACTION, "label": "Argent", "faction": "argent", "isBase": True, "playable": True}],
  "units": [
    {"id": "u2050.Sabre", "label": "Sabre", "faction": "argent", "general": FACTION, "category": "vehicle", "kinds": ["vehicle", "selectable"], "variations": []},
    {"id": "u2050.SabreWreck", "label": "Sabre (wreck)", "faction": "argent", "general": FACTION, "category": "other", "kinds": [], "variations": []}]})
w('bindings.json', {"schema": "gen.skin-bindings/0", "bindings": {
  "u2050.Sabre": {"visualStates": "visual-states/u2050.Sabre.json"},
  "u2050.SabreWreck": {"visualStates": "visual-states/u2050.SabreWreck.json"}}})
turret = [{"slot": "main", "yawNode": "TURRET", "pitchNode": "BARREL", "artYawDeg": 0, "artPitchDeg": 0}]
clip = [{"asset": "anims/sabre.glb", "clip": "sabre.turretscan", "idle": False, "distanceCovered": 0}]
def state(conditions, model, animations=(), mode='loop', turrets=()):
    return {"conditions": conditions, "model": model, "animations": list(animations), "animationMode": mode, "animationFlags": [],
            "speedRange": [1, 1], "hiddenNodes": [], "transitionKey": None, "finishKey": None, "turrets": list(turrets)}
def part(states):
    return {"key": "body", "renderer": "model", "attachTo": None, "teamColor": True, "ignoreConditions": [], "defaultState": 0,
            "states": states, "transitions": []}
w('visual-states/u2050.Sabre.json', {"schema": "gen.visual-states/0", "id": "u2050.Sabre", "parts": [part([
    state([[]], "models/sabre.glb", clip, 'loop', turret),
    state([["reallyDamaged"]], "models/sabre_damaged.glb", clip, 'loop', turret)])], "warnings": []})
w('visual-states/u2050.SabreWreck.json', {"schema": "gen.visual-states/0", "id": "u2050.SabreWreck", "parts": [
    dict(part([state([[]], "models/sabre_wreck.glb", (), 'once')]), teamColor=False)], "warnings": []})
print('ok')
