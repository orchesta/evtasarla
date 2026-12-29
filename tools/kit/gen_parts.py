# -*- coding: utf-8 -*-
"""Source of parts.json (all kit part ids, sizes, pivots). python gen_parts.py
Ids are permanent: saved houses refer to them. Never rename, only add. Sizes are metres, width x height x depth."""
import json, os, collections
HERE = os.path.dirname(os.path.abspath(__file__))
ALL = 'all'
REG = {'ege': 'ege', 'saf': 'safranbolu', 'mar': 'marmara', 'kar': 'karadeniz', 'kon': 'konya', 'dog': 'dogu', 'mrd': 'mardin', 'dyb': 'diyarbakir', 'akd': 'akdeniz', 'ant': 'antep'}
WOOD, WHITE, GREEN, IRONT = '#8f5f42', '#e9e2d4', '#6f917e', None
TINT = {'w': ('paint:timber', '#8f5f42'), 'p': ('paint:woodwork', '#e9e2d4'), 's': ('paint:shutter', '#6f917e'), 'l': ('paint:plaster', '#f3eee2'),
        't': ('paint:textile', '#9e2b25'), 'c': ('paint:clay', '#ffffff'), '-': (None, None)}
ST = {'x': ('x', 'scale', .85, 1.2), 'xs': ('x', 'scale', .85, 1.15), 'y': ('y', 'scale', .85, 1.15), 'xy': ('xy', 'scale', .8, 1.25),
      'r1': ('x', 'repeat', 1.0), 'r05': ('x', 'repeat', .5), 'r2': ('x', 'repeat', 2.0), 'u': ('xyz', 'scale', .8, 1.2), '': None}
PIV = {'h': 'hole', 'w': 'wall', 'f': 'floor', 'g': 'hang'}
DONE = set('opn_window_sash_2x4 opn_window_casement opn_shutter_plank_pair opn_lattice_kafes opn_window_stone_arch opn_door_double_panel '
           'prj_bracket_eliboh str_rail_turned_1m str_post_hayat roof_chimney_mugla crt_gate_tiled crt_oven_dome crt_well crt_tree_olive '
           'crt_pot_geranium anm_hen anm_donkey'.split())
P = []
def cat(name, stage, rows):
    for line in rows.strip().split('\n'):
        f = [x.strip() for x in line.split('|')]
        pid, prio, tr, en, size, piv, st, tint, tris, reg = f
        s = ST[st]
        P.append(dict(id=pid, name_tr=tr, name_en=en, category=name, priority=prio,
                      size=[float(v) for v in size.split('x')], pivot=PIV[piv],
                      stretch=None if not s else dict(axis=s[0], mode=s[1], **({'min': s[2], 'max': s[3]} if s[1] == 'scale' else {'step': s[2]})),
                      tint=TINT[tint][0], tint_default=TINT[tint][1], tris=int(tris),
                      regions=[ALL] if reg == 'all' else [REG[r] for r in reg.split()], stage=stage,
                      status='prototype' if pid in DONE else 'todo',
                      pack='interior' if name == 'interior' else 'core' if prio == 'A' else 'extra'))

# id | prio | TR | EN | w x h x d (m) | pivot h/w/f/g | stretch | tint | tris | regions
cat('window', 3, """
opn_window_sash_2x4 | A | Sürme pencere (2x4 cam) | Sash window, 2x4 panes | 0.70x1.40x0.15 | h | xy | w | 800 | saf mar ege
opn_window_casement | A | Kanatlı pencere, tepe camlı | Casement with top light | 0.80x1.22x0.15 | h | xy | p | 1350 | ege mar
opn_window_tall_casement | A | Uzun sıra pencere | Tall narrow twin casement | 0.70x1.40x0.15 | h | xy | w | 900 | saf mar
opn_window_village_small | A | Küçük köy penceresi | Small village window | 0.60x0.70x0.15 | h | xy | w | 500 | kar kon dog akd
opn_window_wide | B | Geniş pencere | Wide three-part window | 1.40x1.45x0.15 | h | x | w | 1200 | mar ege
opn_window_stone_arch | A | Kemerli demir parmaklıklı taş pencere | Arched stone window with iron grille | 0.90x1.75x0.20 | h | xs | w | 1700 | mrd dyb ant
opn_window_stone_lintel | A | Taş söveli pencere | Stone-framed window | 0.80x1.20x0.20 | h | xy | w | 700 | ege dog akd
opn_window_lobed | B | Dilimli kemerli pencere | Lobed-arch window | 1.00x2.40x0.20 | h | xs | p | 1800 | dyb
opn_window_round_head | B | Yuvarlak kemerli çıkma penceresi | Round-headed window | 0.80x1.70x0.15 | h | xy | p | 1100 | ege mar
opn_window_top_arched | A | Tepe penceresi (alçı vitray) | Upper stained light | 0.45x0.60x0.10 | h | u | l | 500 | saf ege
opn_window_top_square | A | Kare tepe penceresi | Square top light | 0.40x0.40x0.10 | h | u | p | 250 | all
opn_window_vent_round | A | Yuvarlak havalandırma gözü | Round vent | 0.40x0.40x0.10 | h | u | - | 300 | mrd ant dyb
opn_window_slit | A | Ahır mazgalı | Stable slit vent | 0.20x0.50x0.20 | h | y | - | 400 | all
""")
cat('shutter', 3, """
opn_shutter_plank_pair | A | Tahta kepenk (çift) | Plank shutter pair, open | 1.77x1.22x0.09 | h | xy | s | 850 | all
opn_shutter_closed | A | Kapalı kepenk | Closed plank shutters | 0.80x1.22x0.06 | h | xy | s | 500 | all
opn_shutter_panel_pair | A | Aynalı kepenk (çift) | Panelled shutter pair | 1.77x1.22x0.09 | h | xy | s | 900 | saf ege
opn_shutter_louvre_pair | B | Panjur (çift) | Louvred shutter pair | 1.77x1.40x0.09 | h | xy | s | 1400 | mar ege
opn_lattice_kafes | A | Kafes (alt yarı) | Half-height lattice | 0.70x0.70x0.12 | h | xy | w | 350 | all
opn_grille_iron | A | Demir parmaklık | Iron window grille | 0.80x1.20x0.08 | h | xy | - | 300 | all
opn_grille_timber | A | Ahşap parmaklık | Timber window bars | 0.80x1.20x0.06 | h | xy | w | 150 | all
opn_lattice_full | A | Boy kafes | Full-height lattice | 0.70x1.40x0.08 | h | xy | w | 600 | saf kon
""")
cat('door', 3, """
opn_door_double_panel | A | Aynalı çift kanatlı kapı | Panelled double door | 1.40x2.30x0.15 | h | xs | w | 2700 | ege saf mar
opn_door_plank_single | A | Tahta kapı | Ledged plank door | 0.85x1.80x0.12 | h | xy | w | 700 | all
opn_door_plank_double | A | Çift kanatlı tahta kapı | Plank double door | 1.30x2.00x0.12 | h | xs | w | 900 | kar kon akd dog
opn_door_stone_arch | A | Kemerli taş kapı | Arched stone doorway | 1.20x2.30x0.30 | h | xs | w | 1800 | mrd dyb ant kar
opn_door_room_carved | B | Tepelikli oymalı oda kapısı | Carved room door with crest | 1.00x2.20x0.12 | h | xs | w | 1400 | saf
opn_door_glazed_arch | B | Camlı büyük kemer kapı | Glazed great arch door | 2.40x4.00x0.20 | h | xs | p | 2200 | mrd dyb
opn_door_stable | A | Ahır kapısı | Stable door | 1.20x1.70x0.15 | h | xy | w | 500 | all
opn_door_knocker_hand | B | El biçimli tokmak | Hand-shaped knocker | 0.10x0.18x0.06 | w |  | - | 500 | all
""")
cat('projection', 7, """
prj_bracket_eliboh | A | Eli böğründe (oymalı) | Carved S console | 0.13x0.95x0.82 | w | y | w | 850 | saf mar ege
prj_bracket_strut | A | Payanda | Straight timber strut | 0.12x1.20x0.80 | w | u | w | 100 | all
prj_bracket_curved_plank | A | Kıvrık payanda | Curved strut | 0.12x0.90x0.70 | w | u | w | 250 | all
prj_bracket_stacked_beams | B | Bindirmeli konsol | Stacked beam corbel | 0.20x0.60x1.00 | w | u | w | 200 | kar saf
prj_bracket_stone_corbel | A | Taş konsol | Stone corbel | 0.22x0.50x0.60 | w | u | - | 320 | mrd dyb ant akd
prj_bracket_iron_scroll | B | Demir kıvrımlı konsol | Iron scroll bracket | 0.05x0.80x0.80 | w | u | - | 800 | mar ege ant
prj_bracket_eave | A | Saçak payandası | Small eave bracket | 0.08x0.40x0.40 | w | u | p | 200 | mar saf
prj_joist_end | A | Kiriş ucu | Joist end | 0.14x0.16x0.35 | w | u | w | 44 | all
prj_fretwork_arch | A | Süslü ahşap kemer | Scalloped timber arch | 2.00x0.50x0.08 | w | x | p | 700 | ege saf ant
prj_door_hood | A | Kapı sundurması | Tiled door hood | 2.00x0.60x0.55 | w | x | w | 1200 | all
""")
cat('structure', 4, """
str_post_hayat | A | Hayat direği (yastıklı) | Gallery post with bracket capital | 1.04x2.60x0.36 | f | y | w | 850 | ege saf mar
str_post_square | A | Kare ahşap direk | Plain square post | 0.44x2.60x0.34 | f | y | w | 220 | all
str_post_turned | A | Torna direk | Turned post | 0.48x2.60x0.36 | f | y | w | 500 | ege mar
str_post_log | A | Ağaç gövdesi direk | Rough log post on stone | 0.50x2.50x0.40 | f | y | w | 320 | kar dog akd
str_column_stone | A | Taş sütun | Stone column with capital | 0.35x2.80x0.35 | f | y | - | 650 | mrd dyb ant
str_rail_turned_1m | A | Torna korkuluk (1 m) | Turned baluster rail | 1.00x0.85x0.11 | f | r1 | w | 1350 | ege saf
str_rail_plank_1m | A | Daraba korkuluk (1 m) | Plank balustrade | 1.00x0.85x0.08 | f | r1 | w | 280 | all
str_rail_fretsawn_1m | A | Oyma tahtalı korkuluk (1 m) | Fretsawn balustrade | 1.00x0.85x0.08 | f | r1 | w | 1050 | mar ege
str_rail_cross_1m | B | Çapraz korkuluk (1 m) | Cross-braced rail | 1.00x0.90x0.09 | f | r1 | w | 250 | kar dog
str_rail_iron_1m | B | Ferforje korkuluk (1 m) | Wrought iron rail | 1.00x0.95x0.05 | f | r1 | - | 900 | ant mar mrd
str_stair_flight_timber | A | Ahşap merdiven kolu | Timber stair flight (2.8 rise) | 1.00x2.80x3.20 | f | y | w | 900 | all
str_stair_flight_stone | A | Taş merdiven kolu | Stone stair flight | 1.10x2.80x3.60 | f | y | - | 700 | mrd dyb ant akd
str_steps_entry | A | Giriş basamakları | Entry steps | 1.50x0.68x1.20 | w | x | - | 900 | all
str_ladder_hand | B | El merdiveni | Hand ladder | 0.55x3.00x0.20 | f | y | w | 250 | all
str_beam_button | B | Düğmeli hatıl ucu | Button-wall timber end | 0.12x0.12x0.20 | w |  | w | 44 | akd
""")
cat('roof', 6, """
roof_chimney_mugla | A | Muğla bacası | Mugla chimney | 0.80x1.81x0.80 | f | y | - | 800 | ege
roof_chimney_plaster | A | Sıvalı baca | Plastered chimney with cap | 0.45x1.20x0.45 | f | y | l | 300 | all
roof_chimney_tiled_hood | A | Kiremit şapkalı baca | Chimney with tiled hood | 0.50x1.10x0.50 | f | y | l | 500 | saf mar
roof_chimney_mud | A | Kerpiç baca | Squat mud chimney | 0.55x0.64x0.55 | f | y | - | 580 | kon dog
roof_chimney_stone | A | Taş baca | Stone chimney | 0.55x1.20x0.55 | f | y | - | 1400 | kar akd dog
roof_stork_nest | B | Leylek yuvası ve leylek | Stork on nest | 0.90x1.20x0.90 | f | u | - | 1600 | mar ege kon
roof_spout_timber | A | Çörten | Water spout | 0.15x0.12x0.60 | w |  | - | 60 | kon dog dyb mrd
roof_log_end | A | Mertek ucu | Roof pole end | 0.20x0.20x0.45 | w | u | - | 80 | kon dog
roof_loghone | A | Loğ taşı | Roof roller stone | 0.75x0.35x0.70 | f |  | - | 420 | kon dog
roof_brush_fringe | A | Çalı saçak (1 m) | Brushwood roof edge | 1.00x0.18x0.35 | w | r1 | - | 420 | kon dog
roof_kirlangic_mound | B | Kırlangıç örtü tümseği | Swallow-dome roof mound | 2.40x0.90x2.40 | f | u | - | 1100 | dog
roof_satellite_dish | B | Çanak anten | Satellite dish | 0.90x1.00x0.60 | w |  | - | 400 | all
""")
cat('gate_fence', 8, """
crt_gate_tiled | A | Kiremit şapkalı avlu kapısı | Courtyard gate with tiled hood | 2.90x3.00x1.30 | f | xs | w | 4200 | ege mar saf
crt_gate_arch_stone | A | Kemerli taş avlu kapısı | Stone arched courtyard gate | 2.60x3.20x0.60 | f | xs | w | 2500 | mrd dyb ant
crt_gate_wood_simple | A | Ahşap bahçe kapısı | Plain plank gate | 1.60x1.80x0.15 | f | x | w | 700 | all
crt_gate_cart | B | Kuzulu kapı | Cart gate with wicket | 2.60x2.60x0.30 | f | xs | w | 1500 | mar ege
crt_fence_wood_2m | A | Tahta çit (2 m) | Plank fence | 2.00x1.10x0.10 | f | r2 | w | 400 | all
crt_fence_wattle_2m | B | Çalı çit (2 m) | Wattle fence | 2.00x1.10x0.20 | f | r2 | - | 800 | kar akd dog
""")
cat('yard', 8, """
crt_well | A | Kuyu, çıkrık ve kova | Well with windlass and bucket | 1.37x1.90x1.14 | f |  | - | 2300 | all
crt_fountain_wall | A | Duvar çeşmesi | Wall fountain with trough | 1.30x1.70x0.60 | w | xs | - | 1200 | all
crt_pool_round | B | Fıskiyeli havuz | Round fountain pool | 3.00x1.30x3.00 | f | u | - | 1500 | mrd dyb ant
crt_pool_rect | B | Taş havuz | Rectangular stone pool | 2.00x0.45x1.50 | f | xs | - | 300 | mrd akd
crt_oven_dome | A | Kubbeli fırın | Domed bread oven | 1.70x1.63x1.62 | f | u | - | 950 | all
crt_tandir | A | Tandır | Pit oven | 0.90x0.36x0.90 | f |  | - | 300 | dog kon dyb
crt_hearth_open | B | Açık ocak ve kazan | Open hearth with cauldron | 0.90x0.80x0.90 | f |  | - | 600 | all
crt_arbour_vine_3x3 | A | Asma çardağı | Vine pergola | 3.00x2.50x3.00 | f | xs | w | 3700 | all
crt_bench | B | Ahşap bank | Wooden bench | 1.80x0.85x0.60 | f | x | w | 250 | all
crt_taht | B | Ahşap taht (avlu sediri) | Courtyard wooden platform | 2.00x0.90x1.20 | f | u | w | 700 | dyb mrd ant
crt_cart_oxen | B | Kağnı | Ox cart | 1.60x1.30x3.20 | f |  | w | 900 | kon dog
crt_tractor | B | Traktör | Small tractor | 1.80x2.20x3.20 | f |  | - | 2500 | all
crt_woodpile | A | Odun istifi | Firewood stack | 2.00x1.10x0.55 | f | x | - | 1200 | all
crt_dung_stack | B | Tezek yığını | Dung-cake stack | 1.80x1.40x1.80 | f | u | - | 2500 | dog kon
crt_beehive | B | Kara kovan | Log beehive on a stand | 0.90x1.00x0.60 | f |  | - | 350 | kar dog akd
crt_haystack | B | Saman yığını | Hay stack | 2.20x1.40x2.20 | f | u | - | 1400 | kon dog
""")
cat('outbuilding', 8, """
crt_serender | B | Serender | Raised granary (serander) | 3.20x3.80x3.20 | f | xs | w | 3500 | kar
crt_hay_store | B | Samanlık | Hay barn | 3.00x3.00x2.60 | f | xs | w | 1200 | kar mar dog
crt_coop_hen | B | Kümes | Hen coop | 1.60x1.20x1.20 | f |  | w | 500 | all
crt_outhouse | B | Bahçe tuvaleti | Outhouse | 1.00x2.00x1.20 | f |  | w | 400 | all
crt_tent_black | B | Kara çadır | Goat-hair tent | 6.00x2.20x4.00 | f | u | - | 600 | akd
""")
cat('tree', 8, """
crt_tree_olive | A | Zeytin ağacı | Olive tree | 2.90x3.40x2.50 | f | u | - | 3400 | ege akd ant
crt_tree_fruit | A | Meyve ağacı | Fruit tree | 3.00x3.50x3.00 | f | u | - | 2980 | all
crt_tree_pomegranate | B | Nar ağacı | Pomegranate tree | 2.20x2.60x2.20 | f | u | - | 2650 | ege ant mrd akd
crt_tree_plane | B | Çınar | Plane tree | 5.00x8.00x5.00 | f | u | - | 4450 | mar ege
crt_tree_poplar | A | Kavak | Poplar | 1.60x9.00x1.60 | f | u | - | 2850 | kon dog kar
crt_tree_pine | A | Çam | Pine | 3.00x6.00x3.00 | f | u | - | 1800 | kar akd dog
crt_tree_cypress | B | Servi | Cypress | 1.00x6.00x1.00 | f | u | - | 1100 | ege akd
""")
cat('plant', 8, """
crt_pot_geranium | A | Sardunya saksısı | Geranium pot | 0.32x0.51x0.31 | f | u | c | 950 | all
crt_tin_planter | A | Teneke saksı | Tin can planter | 0.30x0.55x0.30 | f | u | s | 600 | all
crt_bush | A | Çalı / şimşir | Shrub | 0.90x0.70x0.90 | f | u | - | 900 | all
crt_vine_wall | B | Duvar asması | Climbing vine | 2.00x2.40x0.30 | w | xs | - | 2000 | all
crt_grass_tuft | A | Ot kümesi | Grass tuft | 0.50x0.35x0.50 | f | u | - | 60 | all
crt_rock_a | A | Kaya | Boulder | 1.20x0.80x1.00 | f | u | - | 220 | all
crt_rock_b | A | Kaya yığını | Rock pile | 2.00x1.10x1.50 | f | u | - | 420 | all
crt_tea_row | B | Çay sırası | Tea hedge | 2.00x0.75x0.90 | f | r2 | - | 1300 | kar
crt_corn_row | B | Mısır sırası | Maize row | 2.00x1.90x0.50 | f | r2 | - | 1100 | kar mar
crt_sunflower | B | Ayçiçeği | Sunflowers | 0.60x1.70x0.50 | f | u | - | 700 | mar ege kon
crt_veg_row | B | Sebze sırası | Vegetable row | 2.00x0.60x0.40 | f | r2 | - | 800 | all
""")
cat('animal', 8, """
anm_hen | A | Tavuk | Hen | 0.26x0.44x0.51 | f | u | - | 1600 | all
anm_rooster | B | Horoz | Rooster | 0.28x0.55x0.55 | f | u | - | 1900 | all
anm_donkey | A | Eşek | Donkey | 0.54x1.67x1.57 | f | xs | - | 3400 | all
anm_cat | A | Kedi | Cat | 0.20x0.35x0.45 | f | u | - | 1700 | all
anm_dog | B | Kangal köpeği | Kangal dog | 0.40x0.80x1.10 | f | u | - | 2400 | all
anm_sheep | B | Koyun | Sheep | 0.50x0.75x1.10 | f | u | - | 2400 | all
anm_goat_kid | B | Oğlak | Goat kid | 0.25x0.55x0.60 | f | u | - | 1600 | akd dog
anm_cow | B | İnek | Cow | 0.75x1.50x2.20 | f | u | - | 3200 | all
""")
cat('interior', 4, """
int_sedir_1m | A | Sedir (1 m) | Window divan module | 1.00x0.85x0.80 | w | r1 | t | 800 | all
int_sedir_corner | A | Sedir köşesi | Divan corner module | 0.80x0.85x0.80 | w |  | t | 650 | all
int_ocak_hood | A | Yaşmaklı ocak | Hooded fireplace | 1.40x2.60x0.45 | w | xs | - | 2200 | saf ege mar
int_ocak_plain | B | Taş ocak | Stone hearth | 1.20x1.60x0.60 | w | xs | - | 1100 | kar kon dog
int_yukluk | A | Yüklük | Bedding cupboard | 1.40x2.20x0.60 | w | x | w | 2500 | all
int_sergen_1m | A | Sergen rafı (1 m) | Perimeter shelf | 1.00x0.25x0.18 | w | r1 | w | 600 | all
int_cupboard_carved | B | Oymalı dolap | Carved wall cupboard | 1.10x2.30x0.35 | w | xs | w | 1700 | saf mrd
int_kilim | A | Kilim | Flat-woven rug | 2.00x0.02x3.00 | f | u | t | 350 | all
int_grain_bin | B | Tahıl ambarı | Grain bin | 2.00x1.70x0.90 | f | x | w | 2000 | all
int_cushion_floor | A | Yer minderi | Floor cushion | 0.55x0.18x0.55 | f | u | t | 350 | all
int_sofra | A | Yer sofrası ve sini | Low tray table set | 1.00x0.30x1.00 | f | u | - | 1500 | all
int_mangal | B | Mangal | Brazier | 0.60x0.70x0.60 | f |  | - | 1100 | all
int_stove | B | Soba ve borusu | Stove with pipe | 0.50x2.20x0.80 | f | y | - | 1400 | all
int_chest | B | Sandık | Dowry chest | 1.10x0.60x0.55 | f | x | w | 900 | all
int_lamp_gas | B | Gaz lambası | Oil lamp | 0.16x0.42x0.16 | f |  | - | 520 | all
int_loom | B | Dokuma tezgâhı | Hand loom | 1.50x1.60x1.20 | f |  | w | 1250 | all
int_bed_brass | B | Pirinç karyola | Brass bed | 1.40x1.50x2.00 | f |  | - | 2100 | mrd ant
int_ceiling_rose | B | Tavan göbeği | Ceiling rosette | 1.50x0.08x1.50 | g | u | w | 800 | saf ege
int_divan_2m | B | Ahşap divan | Wooden divan | 2.00x0.86x0.81 | w |  | w | 3000 | all
int_sedir_blue_1m | B | Mavi sedir (1 m) | Blue window divan module | 1.00x0.84x0.82 | w | r1 | - | 3000 | all
int_table_wood | B | Ahşap masa | Wooden table | 1.20x1.00x0.72 | f |  | w | 3000 | all
int_chair_wood | B | Hasır sandalye | Rush-seat chair | 0.43x0.97x0.46 | f |  | w | 3000 | all
int_tray_table | B | Bakır sini sehpası | Copper tray table | 0.76x0.66x0.76 | f |  | - | 3000 | all
int_cradle | B | Beşik | Rocking cradle | 0.93x0.62x0.66 | f |  | w | 3000 | all
int_mirror_wall | B | Oymalı ayna | Carved mirror | 0.62x0.90x0.11 | w |  | - | 3000 | all
int_clock_wall | B | Sarkaçlı duvar saati | Pendulum wall clock | 0.37x0.90x0.15 | w |  | - | 3000 | all
int_shelf_copper | B | Bakır raflığı | Copper shelf | 1.12x1.00x0.20 | w |  | w | 3000 | all
int_curtain | B | Dantelli perde | Lace-edged curtains | 1.53x1.59x0.13 | w | xs | - | 3000 | all
int_counter_kitchen | B | Mutfak tezgâhı | Kitchen counter | 1.44x1.17x0.60 | w |  | w | 3000 | all
int_dresser | B | Konsol | Chest of drawers | 1.16x1.26x0.56 | w |  | w | 3000 | all
int_radio | B | Lambalı radyo | Valve radio on a stand | 0.62x0.97x0.43 | w |  | - | 3000 | all
int_lamp_wall | B | Duvar lambası | Wall oil lamp | 0.18x0.48x0.18 | w |  | - | 3000 | all
int_kilim_blue | B | Mavi kilim | Indigo kilim | 1.61x0.01x2.44 | f | u | - | 3000 | all
int_pouf | B | Deri puf | Leather pouf | 0.54x0.34x0.54 | f | u | - | 3000 | all
int_spinning_wheel | B | Çıkrık | Spinning wheel | 1.08x0.77x0.37 | f |  | w | 3000 | all
int_rahle | B | Rahle | Folding book stand | 0.35x0.45x0.40 | f |  | w | 3000 | all
""")
cat('props', 8, """
crt_jar_kup | A | Küp | Clay storage jar | 0.60x1.00x0.60 | f | u | c | 300 | all
crt_jar_testi | A | Testi | Water jug | 0.24x0.40x0.24 | f | u | c | 250 | all
crt_barrel | B | Fıçı | Barrel | 0.80x1.00x0.80 | f | u | w | 400 | mar kar
crt_sack | B | Çuval | Grain sack | 0.50x0.70x0.45 | f | u | - | 200 | all
crt_basket | B | Sepet | Basket | 0.45x0.35x0.45 | f | u | - | 300 | all
crt_dry_peppers | A | Kurutmalık biber dizisi | Strung peppers | 0.30x0.80x0.08 | g | y | - | 400 | ant kon mar
crt_kilim_hang | A | Asılı kilim | Kilim hung over a rail | 1.10x0.80x0.16 | f | u | - | 160 | all
crt_laundry_line | A | Çamaşır ipi | Washing line | 3.00x1.90x0.20 | f | x | - | 250 | all
crt_churn_yayik | B | Yayık | Butter churn | 0.35x1.00x0.35 | f |  | w | 200 | all
crt_pumpkins | B | Balkabağı yığını | Pumpkin pile | 0.90x0.45x0.70 | f | u | - | 700 | all
crt_cay_set | A | Semaver ve çay bardakları | Samovar tea set | 0.60x0.55x0.45 | f |  | - | 800 | all
""")
cat('season', 8, """
crt_snowman | B | Kardan adam | Snowman | 0.70x1.30x0.70 | f | u | - | 1500 | all
crt_newyear_tree | B | Yılbaşı ağacı | New Year tree | 2.20x3.60x2.20 | f | u | - | 2600 | all
crt_snow_pile | B | Kar yığını | Snow drift | 1.60x0.45x1.00 | f | u | - | 350 | all
crt_leaf_pile | B | Yaprak yığını | Autumn leaf pile | 1.20x0.25x1.20 | f | u | - | 400 | all
crt_flag_tr | A | Türk bayrağı | Turkish flag on pole | 0.90x0.60x0.05 | w | u | - | 900 | all
crt_swing | B | Salıncak | Tree swing | 0.60x2.20x0.30 | g |  | w | 300 | all
""")

# ---- how props stand: where, whether things may stand on them or under them, trunk size of trees (m) ----
FLAT = {'int_kilim', 'int_kilim_blue', 'crt_tandir'}
TRUNK = dict(crt_tree_olive=.7, crt_tree_fruit=.5, crt_tree_pomegranate=.5, crt_tree_plane=1.0, crt_tree_poplar=.5, crt_tree_pine=.5, crt_tree_cypress=.6, crt_arbour_vine_3x3=None)
PORCH = {'crt_pot_geranium', 'crt_tin_planter', 'crt_jar_kup', 'crt_jar_testi', 'crt_bench', 'crt_churn_yayik', 'crt_basket', 'crt_sack', 'crt_cay_set', 'int_sofra', 'int_cushion_floor', 'int_kilim', 'crt_taht', 'anm_cat'}
for q in P:
    if q['id'][:4] not in ('crt_', 'anm_', 'int_') and q['id'] != 'roof_stork_nest': continue
    q['place'] = 'room' if q['id'].startswith('int_') and q['id'] not in PORCH else 'roof' if q['id'].startswith('roof') else 'wall' if q['pivot'] == 'wall' and not q['id'].startswith('int_') else 'yard'
    if q['id'] in PORCH: q['porch'] = True
    if q['id'] in FLAT: q['flat'] = True
    if q['id'] in TRUNK: q['trunk'] = TRUNK[q['id']] or 0.0

# ---- validation ----
ids = [p['id'] for p in P]
dup = [k for k, v in collections.Counter(ids).items() if v > 1]; assert not dup, dup
assert DONE <= set(ids), DONE - set(ids)
# pack budgets in triangles (prototypes: 0.95 vertices per triangle, 12.7 B/vertex on disk, 5.2 B/vertex brotli)
CAP = dict(core=77000, interior=80000, extra=69000)
tot = {k: dict(parts=sum(p['pack'] == k for p in P), tris=sum(p['tris'] for p in P if p['pack'] == k), tris_cap=CAP[k]) for k in CAP}
for k, v in tot.items(): assert v['tris'] <= v['tris_cap'], (k, v)
assert 110 <= len(P) <= 200, len(P)
tot['priority'] = dict(collections.Counter(p['priority'] for p in P))
out = dict(version=1, units='metres', axes='x right, y up, z front', packs={'core': 'first load', 'interior': 'cut-away view', 'extra': 'when a house needs it'},
           note='Generated by gen_parts.py. size=[w,h,d]; for pivot "hole" w,h are the wall hole. tris is a ceiling.', totals=tot, parts=P)
with open(os.path.join(HERE, 'parts.json'), 'w', encoding='utf-8', newline='\n') as f:
    f.write('{\n' + ',\n'.join(f' {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in out.items() if k != 'parts')
            + ',\n "parts": [\n' + ',\n'.join('  ' + json.dumps(p, ensure_ascii=False) for p in P) + '\n ]\n}\n')
print(len(P), tot)
