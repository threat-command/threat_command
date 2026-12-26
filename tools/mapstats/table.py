"""Print the per-type summary from road-patterns.json as text (median (q1-q3)), for the write-up."""
import json
import os

d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "road-patterns.json")))
keys = ['network_km_per_km2', 'km2_S1100', 'km2_S1200', 'km2_S1400', 'share_S1100', 'share_S1200', 'share_S1400', 'intersections_per_km2', 'dead_ends_per_km2', 'deg_dead_end', 'deg_T', 'deg_four_way',
        'dead_end_length_share', 'cul_de_sac_per_km2', 'junction_right_share', 'junction_acute_share', 'orientation_order', 'grid_alignment', 'sinuosity_median', 'sinuosity_p90', 'curvature_deg_per_km',
        'n_blocks', 'block_ha_median', 'parallel_spacing_median', 'road_grade_pct_median', 'road_grade_pct_p90', 'terrain_slope_pct_median', 'slope_at_roads_pct_median', 'grade_over_slope',
        'contour_cos_mean', 'share_grade_over_8pct', 'nlcd_21', 'nlcd_22', 'nlcd_23', 'nlcd_24', 'nlcd_41', 'nlcd_81', 'nlcd_82', 'nlcd_90', 'nlcd_95']
T = list(d['types'])


def f(x):
    if not x or x['median'] is None:
        return '-'
    return '%.3g (%.3g-%.3g)' % (x['median'], x['q1'], x['q3'])


print('| |' + '|'.join(T) + '|')
for k in keys:
    print(k, '|' + '|'.join(f(d['types'][t]['summary'].get(k)) for t in T))
for t in T:
    print(t, d['types'][t].get('n_tiles'), d['types'][t]['pooled'])
    if 'bridges' in d['types'][t]:
        print('  ', d['types'][t]['bridges'], d['types'][t]['states'], d['types'][t]['share_of_eligible_with_under_300m_road'])
print('OURS')
ok = ['network_km_per_km2', 'intersections_per_km2', 'dead_ends_per_km2', 'deg_dead_end', 'orientation_order', 'sinuosity_median', 'curvature_deg_per_km', 'n_blocks', 'parallel_spacing_median',
      'road_grade_pct_median', 'slope_at_roads_pct_median', 'terrain_slope_pct_median', 'contour_cos_mean', 'buildings_per_km2', 'trees_per_km2', 'bridges_per_map']
for g, v in d['ours']['groups'].items():
    print(g, v['n_maps'], {k: f(v['summary'].get(k)) for k in ok}, v.get('pooled'))
