# 2050 muzzle audit

Where a shot leaves each armed 2050 model. "Before" is what the unit layer did until the 2050 look pass: the model's own MUZZLE bone where it had one, else the far end of the model's bounding box along the aim at 0.6 of its height
(outside the silhouette for a round hull, at the foot of a bunker, at a rotor tip). "Now" is `unit-bindings.json` `muzzle` (`npm run content -- muzzles`): the barrel tip, the turret front, the soldier's hand and weapon, or a hand-placed
point (`tools/content/muzzle-overrides.json`). Model frame: x forward, y up, z to the side; model units -> world units (x the binding scale). The carrier is the node the point follows, so it turns and pitches with the barrel.

78 rows; 45 points moved (a model with its own bone in the right place, or a turret/barrel point, is the same rule as before).

| unit | weapons | before (model -> world) | now (model -> world) | source: carrier | |
|---|---|---|---|---|---|
| Anvil | TwinCannon | (6.20, 4.21, -0.55) -> (37.78, 25.65, -3.33) | (6.20, 4.21, -0.55) -> (37.78, 25.65, -3.33) | bone: BARREL | same rule as before |
|  |  | (6.20, 4.21, 0.56) -> (37.79, 25.63, 3.42) | (6.20, 4.21, 0.56) -> (37.79, 25.63, 3.42) | bone: BARREL | same rule as before |
| Auger | AugerDrill | (3.25, 2.38, -0.00) -> (26.58, 19.46, -0.03) | (2.31, 2.01, 0.47) -> (18.86, 16.40, 3.87) | hull: AUGER | moved |
| Barb | PrintedRocket | (0.62, 1.98, 0.00) -> (2.79, 8.92, 0.00) | (0.60, 2.99, 0.25) -> (2.69, 13.50, 1.12) | weapon: R_Clavicle | moved |
| Bison | GunshipRocket | (11.74, 6.70, -0.01) -> (51.45, 29.35, -0.02) | (8.95, 5.55, -0.57) -> (39.20, 24.33, -2.52) | hull: BISON | moved |
| Blockhouse | CasemateGun | (4.58, 3.29, 0.00) -> (14.17, 10.17, 0.00) | (-2.09, 5.38, 1.97) -> (-6.47, 16.64, 6.10) | authored: BLOCKHOUSE | moved |
| Brand | Flamer, BrandBurningGround | (2.37, 2.21, 0.00) -> (20.87, 19.42, 0.03) | (2.37, 2.21, 0.00) -> (20.87, 19.42, 0.03) | bone: BARREL | same rule as before |
| Breaker | ShapedCharge | (0.86, 1.98, -0.00) -> (3.88, 8.95, -0.01) | (0.78, 3.11, 0.36) -> (3.52, 14.05, 1.62) | weapon: R_Clavicle | moved |
| Cinder | CinderBomb, CinderLineRun | (1.18, 0.22, 0.00) -> (4.29, 0.79, 0.00) | (1.18, 0.22, 0.00) -> (4.29, 0.79, 0.00) | bone: CINDER | same rule as before |
| Comet | CometBomb, CometLineRun | (5.05, 1.47, 0.00) -> (20.01, 5.84, 0.01) | (0.50, 0.80, 0.00) -> (1.98, 3.17, 0.00) | authored: COMET | moved |
| CommandHub | TapCannon | (14.41, 17.11, 0.00) -> (46.34, 55.06, 0.01) | (-1.46, 28.53, -0.68) -> (-4.68, 91.78, -2.19) | authored: COMMAND-HUB | moved |
| Conductor | DroneGun | (0.75, 1.98, -0.00) -> (3.96, 10.42, -0.01) | (0.50, 2.52, -0.05) -> (2.64, 13.30, -0.27) | hull: CONDUCTOR | moved |
| Crucible | SiegeGun | (8.40, 3.50, -0.00) -> (62.17, 25.88, -0.01) | (8.40, 3.50, -0.00) -> (62.17, 25.88, -0.01) | bone: BARREL | same rule as before |
| Dart | DartGun, DartRounds | (2.80, 2.03, 0.00) -> (20.23, 14.63, 0.00) | (1.71, 3.17, -0.00) -> (12.32, 22.88, -0.01) | turret: TURRET | same rule as before |
| Decree | DecreeGun | (8.11, 5.72, 0.00) -> (80.37, 56.67, 0.00) | (8.11, 5.72, 0.00) -> (80.37, 56.67, 0.00) | bone: DECREE | same rule as before |
| Ember | Artillery, EmberBurningGround | (5.45, 6.60, 0.37) -> (24.60, 29.79, 1.66) | (5.45, 6.60, 0.37) -> (24.60, 29.79, 1.66) | bone: BARREL | same rule as before |
| FlakNest | NestRockets | (7.78, 6.51, 0.00) -> (17.88, 14.97, 0.01) | (4.62, 6.00, -1.99) -> (10.62, 13.80, -4.58) | hull: FLAK-NEST | moved |
| Flint | ThermitePods | (3.65, 1.17, -0.00) -> (20.02, 6.41, -0.00) | (3.65, 1.05, 0.11) -> (20.02, 5.79, 0.59) | hull: FLINT | moved |
| ForwardRelay | ArcGun | (5.35, 6.47, -0.00) -> (24.03, 29.03, -0.01) | (1.30, 9.55, 0.04) -> (5.85, 42.87, 0.16) | hull: FORWARD-RELAY | moved |
| Gnat | GnatGun | (2.16, 0.70, -0.00) -> (16.09, 5.23, -0.00) | (2.16, 0.70, -0.00) -> (16.09, 5.23, -0.00) | bone: GNAT | same rule as before |
| Hail | AaGun, HailFlakGun | (4.10, 3.00, 0.01) -> (19.89, 14.56, 0.03) | (2.10, 4.10, 0.00) -> (10.18, 19.87, 0.00) | authored: HAIL | moved |
| Heap | HeavyScrapCannon | (3.89, 4.14, -0.01) -> (21.96, 23.34, -0.08) | (3.89, 4.14, -0.01) -> (21.96, 23.34, -0.08) | bone: BARREL | same rule as before |
| Interceptor | CapacitorMissile, InterceptorBanks | (2.05, 1.90, 0.00) -> (7.65, 7.09, 0.00) | (0.75, 1.89, -0.41) -> (2.81, 7.06, -1.53) | hull: INTERCEPTOR | moved |
| Lancer | SmartMissile | (0.48, 2.02, 0.00) -> (2.12, 8.93, 0.02) | (0.42, 3.16, 0.27) -> (1.86, 13.95, 1.19) | weapon: R_Clavicle | moved |
| Levy | ConscriptRifle | (0.59, 1.98, 0.00) -> (2.67, 8.93, 0.01) | (0.41, 1.32, 1.09) -> (1.87, 5.94, 4.94) | weapon: R_Hand | moved |
| Lien | LienDrain | (3.88, 3.16, 0.12) -> (55.89, 45.48, 1.68) | (3.88, 3.16, 0.12) -> (55.89, 45.48, 1.68) | bone: LIEN | same rule as before |
| LocustGnat | LocustRunGun | (2.16, 0.70, -0.00) -> (16.90, 5.49, -0.00) | (2.16, 0.70, -0.00) -> (16.90, 5.49, -0.00) | bone: GNAT | same rule as before |
| Longbow | MissileArtillery | (2.90, 2.60, 0.00) -> (22.63, 20.26, 0.00) | (0.54, 4.07, 0.19) -> (4.23, 31.71, 1.47) | authored: LONGBOW | moved |
| Lumen | AaLaser | (2.95, 2.90, -0.38) -> (19.30, 18.99, -2.51) | (2.95, 2.90, -0.38) -> (19.30, 18.99, -2.51) | bone: BARREL | same rule as before |
|  |  | (2.73, 2.90, 1.49) -> (17.86, 19.00, 9.74) | (2.73, 2.90, 1.49) -> (17.86, 19.00, 9.74) | bone: BARREL | same rule as before |
| Magpie | ScrapCannon | (4.39, 4.42, -1.74) -> (14.88, 15.00, -5.90) | (4.39, 4.42, -1.74) -> (14.88, 15.00, -5.90) | bone: BARREL | same rule as before |
|  |  | (5.50, 4.37, 0.51) -> (18.66, 14.82, 1.74) | (5.50, 4.37, 0.51) -> (18.66, 14.82, 1.74) | bone: BARREL | same rule as before |
| Mandate | MandateGun, MandateRockets, MandateOverdraw | (1.50, 3.60, -0.00) -> (15.10, 36.17, -0.01) | (1.50, 1.77, -2.14) -> (15.07, 17.78, -21.50) | authored: L_Hand | moved |
| Mantis | HeliCannon | (6.60, 2.22, 0.00) -> (28.61, 9.60, 0.01) | (5.13, 2.06, 0.90) -> (22.22, 8.91, 3.89) | hull: MANTIS | moved |
| Mire | Corrosive, CorrosiveMachines | (2.90, 2.26, -0.00) -> (15.61, 12.17, -0.00) | (2.80, 1.60, 1.20) -> (15.05, 8.60, 6.45) | authored: MIRE | moved |
| Needle | NeedleRifle, NeedleGarrisonShot | (0.60, 1.98, 0.00) -> (2.70, 8.94, 0.02) | (0.20, 1.80, 0.97) -> (0.90, 8.13, 4.41) | weapon: R_Hand | moved |
| Nomad | NomadCarbine | (0.74, 1.99, 0.02) -> (3.32, 8.93, 0.08) | (0.71, 1.58, 1.17) -> (3.21, 7.11, 5.24) | weapon: R_Hand | moved |
| Packet | PacketRocket | (1.46, 1.98, -0.00) -> (11.15, 15.06, -0.00) | (1.27, 3.21, 0.28) -> (9.68, 24.44, 2.11) | hull: PACKET | moved |
| Partisan | ScrapRifle | (0.61, 1.98, 0.00) -> (2.74, 8.93, 0.00) | (0.46, 1.51, 0.81) -> (2.06, 6.81, 3.64) | weapon: R_Hand | moved |
| Phalanx | PhalanxHammer | (0.95, 2.40, -0.00) -> (7.72, 19.53, -0.01) | (0.85, 2.45, -1.60) -> (6.92, 19.96, -13.03) | authored: L_Hand | moved |
| Pyre | HeavyArtillery | (6.79, 3.77, 0.00) -> (39.54, 21.92, 0.01) | (6.60, 4.46, 0.21) -> (38.41, 25.96, 1.22) | authored (wins over the bone): BARREL | moved |
| RailBattery | RailBattery | (6.05, 5.43, 0.00) -> (21.02, 18.84, 0.00) | (6.05, 6.66, 0.61) -> (21.02, 23.11, 2.12) | hull: RAIL-BATTERY | moved |
| Ram | RamCannon | (4.15, 3.05, 0.04) -> (21.00, 15.45, 0.20) | (4.15, 3.05, 0.04) -> (21.00, 15.45, 0.20) | bone: BARREL | same rule as before |
| Rattler | ScrapAutocannon, RattlerFlakGun | (3.25, 2.18, -0.00) -> (24.65, 16.52, -0.01) | (1.05, 2.79, 0.04) -> (7.94, 21.17, 0.33) | turret: TURRET | same rule as before |
| Razor | BikeGun | (2.45, 2.15, -0.00) -> (12.00, 10.52, -0.01) | (1.30, 2.30, 0.00) -> (6.37, 11.27, 0.00) | authored: RAZOR | moved |
| RelayPylon | RelayPylonLiveMesh | (0.00, 7.50, 0.00) -> (0.00, 33.75, 0.00) | (0.00, 7.50, 0.00) -> (0.00, 33.75, 0.00) | bone: RELAY-PYLON | same rule as before |
| Ripper | SawBlades, SawCutters | (0.66, 1.98, 0.00) -> (5.00, 15.08, 0.03) | (0.66, 2.99, 0.09) -> (5.00, 22.77, 0.67) | hull: RIPPER | moved |
| Rookery | CarrierGun | (-2.32, 4.72, -0.02) -> (-9.64, 19.60, -0.07) | (-2.32, 4.72, -0.02) -> (-9.64, 19.60, -0.07) | bone: ROOKERY | same rule as before |
| RotaryTurret | RotaryGun | (2.85, 2.20, -0.00) -> (10.70, 8.25, -0.00) | (2.85, 2.34, 0.07) -> (10.70, 8.78, 0.25) | hull: ROTARY-TURRET | moved |
| Sabre | Coilgun | (4.95, 2.63, -0.00) -> (22.50, 11.94, -0.01) | (4.95, 2.63, -0.00) -> (22.50, 11.94, -0.01) | bone: BARREL | same rule as before |
| Sentinel | TurretGun, SentinelLance | (3.00, 2.90, 0.00) -> (12.48, 12.09, 0.00) | (3.00, 3.30, 0.45) -> (12.48, 13.72, 1.86) | turret: TURRET | same rule as before |
| Shade | ShadeStrike | (3.56, 1.38, 0.00) -> (9.46, 3.68, 0.00) | (3.10, 1.25, 1.09) -> (8.25, 3.32, 2.90) | hull: SHADE | moved |
| ShadeMunition | ShadeDive | (0.98, 0.64, 0.00) -> (5.17, 3.38, 0.00) | (0.71, 0.56, -0.02) -> (3.74, 2.97, -0.13) | hull: SWARM-DRONE | moved |
| Shrike | ShrikeMissile | (2.89, 0.78, 0.00) -> (18.37, 4.94, 0.00) | (2.66, 0.68, 0.79) -> (16.91, 4.31, 5.02) | hull: SHRIKE | moved |
| Skitter | RocketSalvo | (2.30, 1.79, 0.00) -> (14.01, 10.90, 0.01) | (-0.22, 2.72, -0.30) -> (-1.34, 16.54, -1.80) | turret: TURRET | same rule as before |
| Sling | SlingMissile | (6.10, 4.27, -0.00) -> (20.93, 14.63, -0.00) | (4.39, 6.90, -0.72) -> (15.04, 23.64, -2.47) | authored: SLING | moved |
| Spindle | SpindleRifle, SpindleHighDraw | (2.01, 2.48, -0.00) -> (16.43, 20.31, -0.00) | (1.95, 1.88, 1.95) -> (15.96, 15.39, 15.96) | authored: SPINDLE | moved |
| Stalker | StalkerRifle | (0.72, 1.98, -0.01) -> (6.07, 16.76, -0.04) | (0.69, 0.72, 0.81) -> (5.85, 6.08, 6.88) | weapon: R_Hand | moved |
| Stoker | FlameLance | (2.15, 1.98, 0.22) -> (9.69, 8.93, 1.00) | (2.03, 0.56, 1.64) -> (9.17, 2.52, 7.38) | weapon: R_Hand | moved |
| Stratos | StratosGun | (3.00, 0.76, 0.11) -> (15.49, 3.92, 0.55) | (3.00, 0.76, 0.11) -> (15.49, 3.92, 0.55) | bone: BARREL | same rule as before |
|  |  | (3.00, 0.75, 0.38) -> (15.51, 3.87, 1.94) | (3.00, 0.75, 0.38) -> (15.51, 3.87, 1.94) | bone: BARREL | same rule as before |
| StrikeCorridorStriker | StrikeCorridorBomb | (5.05, 1.47, 0.00) -> (20.01, 5.84, 0.01) | (0.50, 0.80, 0.00) -> (1.98, 3.17, 0.00) | authored: COMET | moved |
| SwarmDrone | DroneGun | (0.98, 0.64, 0.00) -> (5.17, 3.38, 0.00) | (0.71, 0.56, -0.02) -> (3.74, 2.97, -0.13) | hull: SWARM-DRONE | moved |
| Talon | TalonMissile, TalonGun | (1.85, 0.36, -0.04) -> (11.52, 2.23, -0.26) | (1.85, 0.36, -0.04) -> (11.52, 2.23, -0.26) | bone: TALON | same rule as before |
| Thresher | FlakShell, FlakBurst, ThresherFlakPoint, ThresherFlakFocus | (3.30, 2.60, -0.01) -> (24.60, 19.38, -0.06) | (3.30, 2.60, -0.01) -> (24.60, 19.38, -0.06) | bone: BARREL | same rule as before |
| Trojan | TrojanDetonate | (4.65, 3.46, -0.00) -> (20.00, 14.86, -0.01) | (4.38, 3.25, 0.10) -> (18.83, 13.98, 0.42) | hull: TROJAN | moved |
| Vesper | HeroRifle | (0.68, 1.98, 0.05) -> (3.08, 8.93, 0.21) | (0.57, 1.43, 1.11) -> (2.58, 6.46, 5.01) | weapon: R_Hand | moved |
| Veto | AaMissile | (3.00, 2.99, -0.00) -> (12.48, 12.45, -0.00) | (0.77, 4.30, -1.32) -> (3.20, 17.88, -5.49) | authored (wins over the bone): TURRET | moved |
|  |  | (3.00, 2.99, -0.00) -> (12.48, 12.45, -0.00) | (0.46, 4.34, 1.42) -> (1.90, 18.04, 5.89) | authored (wins over the bone): TURRET | moved |
| Vigil | VigilCannon | (4.81, 4.58, 0.00) -> (14.85, 14.15, 0.01) | (4.81, 4.58, 0.00) -> (14.85, 14.15, 0.01) | bone: BARREL | same rule as before |
| WarRig | ScrapCannon, WarRigFlakGun | (6.65, 4.29, 0.00) -> (22.64, 14.62, 0.00) | (4.00, 5.20, 0.00) -> (13.62, 17.71, 0.00) | authored: WAR-RIG | moved |
| Warden | SmartCarbine | (0.61, 1.98, 0.01) -> (3.18, 10.43, 0.04) | (0.42, 1.39, 1.08) -> (2.21, 7.31, 5.66) | weapon: R_Hand | moved |
| Wraith | WraithRifle | (0.41, 1.98, 0.00) -> (1.85, 8.93, 0.00) | (0.22, 1.41, 1.03) -> (0.99, 6.37, 4.66) | weapon: R_Hand | moved |
| Writ | SiegeShell | (6.00, 9.66, 0.69) -> (41.23, 66.37, 4.73) | (6.00, 9.66, 0.69) -> (41.23, 66.37, 4.73) | bone: WRIT | same rule as before |
| obj.DroneTower | ObjDroneSwarm | (6.25, 7.21, -1.65) -> (28.15, 32.44, -7.43) | (6.25, 7.21, -1.65) -> (28.15, 32.44, -7.43) | bone: DRONE-TOWER | same rule as before |
|  |  | (-4.56, 7.91, -4.59) -> (-20.50, 35.59, -20.66) | (-4.56, 7.91, -4.59) -> (-20.50, 35.59, -20.66) | bone: DRONE-TOWER | same rule as before |
|  |  | (-1.70, 8.61, 6.24) -> (-7.64, 38.74, 28.09) | (-1.70, 8.61, 6.24) -> (-7.64, 38.74, 28.09) | bone: DRONE-TOWER | same rule as before |
| obj.MisfireCannon | ObjMisfireShell, ObjAccurateShell | (5.30, 7.49, 0.03) -> (23.87, 33.71, 0.14) | (5.30, 7.49, 0.03) -> (23.87, 33.71, 0.14) | bone: BARREL | same rule as before |
