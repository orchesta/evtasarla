"""The one table of texture layers. id = model.ts LAYER. tile = metres per repeat.

Keys: scan (asset id, site 'ph' unless 'ac') or make (function in compose.py, `uses` lists its scans),
rot (quarter turns CCW), flat (0..1, removal of large-scale drift), nflat, sat, contrast, nscale, cav, ao_pow,
normal / gloss / snow (written to layers.json), crf = (colour, normal) AVIF quality.
"""


def L(id, name, tile, **kw):
    return dict(id=id, name=name, tile=tile, normal=1.0, gloss=0.05, snow=0.5, **{}) | kw


LAYERS = [
    L(1, 'rubble', 2.4, scan='stone_wall', snow=0.55, cav=0.65, flat=0.9, sat=0.85),
    L(2, 'rubble_lime', 2.5, make='rubble_lime', uses=['stone_wall', 'clay_plaster'], snow=0.4, flat=0.9, cav=0.4, sat=0.85),
    L(3, 'rubble_dark', 2.4, scan='rock_wall_13', snow=0.5, flat=0.9, sat=0.8, contrast=0.92),
    L(4, 'ashlar', 2.5, scan='white_sandstone_bricks_03', snow=0.3, flat=0.85),
    L(5, 'basalt', 2.4, scan='stone_wall_05', snow=0.35, sat=0.3, contrast=1.15, nscale=1.15, flat=0.9),
    L(6, 'mud', 2.0, contrast=1.15, nscale=1.3, make='mud', uses=['clay_plaster', 'dirt_floor', 'clay_floor_001', 'mud_cracked_dry_03'], snow=0.45, flat=0.75, cav=0.4, sharpen=0.35),
    L(7, 'adobe', 2.0, make='adobe', uses=['white_sandstone_bricks', 'clay_plaster'], snow=0.4, sat=0.9, flat=0.7),
    L(8, 'lime', 2.4, make='lime', uses=['painted_plaster_wall', 'medieval_wall_01', 'clay_plaster', 'clay_floor_001', 'mud_cracked_dry_03'],
      snow=0.15, gloss=0.08, flat=0.5, sat=0.6, cav=0.35, sharpen=0.35),
    L(9, 'boards', 2.2, scan='weathered_brown_planks', snow=0.25, gloss=0.12, sat=0.75, contrast=0.9, flat=0.9,
      heal=[(0.585, 0.645, 0.15, 0.085, -0.34, 0.0), (0.0, 0.574, 0.21, 0.08, 0.42, 0.0)]),
    L(10, 'wood', 1.25, make='timber', uses=['old_planks_02'], snow=0.3, gloss=0.15, flat=0.9, nscale=1.2),
    L(11, 'log', 1.6, scan='wood_trunk_wall', rot=1, snow=0.35, gloss=0.1, sat=0.85),
    L(12, 'brick', 1.4, scan='red_brick', snow=0.35, flat=0.95, flat_radius=0.045),
    L(13, 'tile', 2.0, make='tile_clay', uses=['red_plaster_weathered', 'worn_mossy_plasterwall', 'rock_boulder_dry'],
      snow=0.85, gloss=0.12, flat=0.8, cav=0.35),
    L(14, 'shingle', 2.4, scan='roof_slates_02', snow=0.8, flat=0.95, flat_radius=0.045),
    L(15, 'cobble', 2.0, scan='cobblestone_floor_08', snow=0.75, flat=0.9),
    L(16, 'flagstone', 1.8, scan='monastery_stone_floor', snow=0.75, sat=0.35, flat=0.95, calm=0.9, contrast=0.92),
    L(17, 'basalt_paving', 1.8, scan='grey_stone_path', snow=0.75, sat=0.4, flat=0.9),
    L(18, 'grass', 2.0, scan='Grass004', site='ac', snow=0.9, flat=0.8, flat_radius=0.07, nscale=0.8, cav=0.45),
    L(19, 'soil', 2.07, make='soil', uses=['dirt_floor', 'brown_mud_dry'], snow=0.85, flat=0.92, sat=0.68, sharpen=0.35, calm=0.8),
    L(20, 'straw', 1.9, make='straw', uses=['reed_roof_04'], snow=0.8, flat=0.9, flat_radius=0.06),
    L(21, 'bark', 1.0, scan='bark_brown_02', snow=0.3, sat=0.55, flat=0.9, calm=0.85),
    L(22, 'leaf', 1.0, make='leaf', normal=0.6, gloss=0.08, snow=0.6, cap={512: (28, 36), 1024: (90, 120)}),
    L(23, 'cloth', 1.0, make='cloth', uses=['hessian_380'], snow=0.2, gloss=0.02, nscale=1.3),
    L(24, 'rock', 2.7, scan='rock_face_03', snow=0.7, sat=0.5, flat=0.85, flat_radius=0.07),
    L(25, 'metal', 1.0, scan='blue_metal_plate', crop=(0.33, 0.25, 0.40, 0.40), cav=0.0, ao_pow=0.0, snow=0.5, gloss=0.55, sat=0.1, contrast=0.8, flat=0.95, flat_radius=0.04,
      normal=0.7),
    L(26, 'kilim', 1.0, make='kilim', snow=0.0, gloss=0.02),
]
BY_NAME = {l['name']: l for l in LAYERS}
