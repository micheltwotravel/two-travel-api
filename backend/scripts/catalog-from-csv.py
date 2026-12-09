#!/usr/bin/env python3
"""Convierte el CSV exportado de la hoja "Concierge Services - COL/MEX" (pestaña del catálogo) a data/catalog.json.
Uso: python3 scripts/catalog-from-csv.py ruta/al/export.csv data/catalog.json"""
import csv, io, json, re, sys, unicodedata, collections

src, dst = sys.argv[1], sys.argv[2]
rows = list(csv.reader(io.StringIO(open(src, encoding='utf-8-sig').read())))
sheets = [i for i, r in enumerate(rows) if len(r) == 1 and r[0].startswith('## Sheet name')]
start, end = sheets[0], (sheets[1] if len(sheets) > 1 else len(rows))
hdr = rows[start + 1]
raw = [collections.defaultdict(str, zip(hdr, r)) for r in rows[start + 3:end] if len(r) > 2 and r[1].strip()]

def slugify(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')

def cop(v):
    v = (v or '').strip().replace(',', '').replace('.', '')
    return int(v) if v.isdigit() else None

def split(v):
    return [x.strip(' .') for x in re.split(r'[;,]\s*', v or '') if x.strip(' .')]

PER_GROUP_SKUS = ('TRANS-', 'SERV-060', 'SERV-061', 'SERV-062', 'SERV-063')
KIND = {'transportation': 'service', 'services': 'service'}

items, issues, by_slug, by_key = [], collections.defaultdict(list), {}, {}
for d in raw:
    sku, name = d['sku'].strip(), d['name_en'].strip()
    if not re.fullmatch(r'[A-Z]+-\d+', sku):
        issues['filas_corridas_omitidas'].append(f"sku='{sku}' name='{name}' ({d['subcategory'].strip()[:60]}...)"); continue
    cat = d['category_es'].strip()
    kind = 'boat' if sku == 'TOUR-009' else KIND.get(cat, 'experience')
    t1, t2 = cop(d['price_tier_1']), cop(d['price_tier_2'])
    note = None if t1 else (d['price_tier_1'].strip() or None)
    cmax = int(d['capacity_max']) if d['capacity_max'].strip().isdigit() else None
    cmin = int(d['capacity_min']) if d['capacity_min'].strip().isdigit() else None
    if d['city'].strip().lower() != 'cartagena': issues['ciudad_rara'].append(f"{sku} {name}: city='{d['city'].strip()}' (se asumió Cartagena)")
    item = {
        'sku': sku, 'slug': slugify(name), 'name': name, 'nameEs': d['name'].strip() or name, 'kind': kind, 'category': cat,
        'subcategory': d['subcategory_en'].strip() or d['subcategory'].strip(), 'subcategorySlug': d['subcategory'].strip(),
        'destination': 'cartagena', 'neighborhood': d['location'].strip() or None,
        'descriptionEn': d['description_en'].strip(), 'descriptionEs': d['description_es'].strip(),
        'highlightsEn': split(d['highlights_en']), 'highlightsEs': split(d['highlights']),
        'schedule': d['schedule'].strip() or None, 'dressCode': d['dress_code_en'].strip() or None,
        'cancellation': d['cancellation'].strip() or None, 'deposit': d['deposit_en'].strip() or None,
        'capacityMin': cmin, 'capacityMax': cmax, 'duration': d['duration'].strip() or None,
        'priceLevel': d['$$$'].strip() or None, 'priceTier1Cop': t1, 'priceTier2Cop': t2, 'priceNote': note,
        'pricingUnit': 'per_group' if sku.startswith(PER_GROUP_SKUS) else 'per_person',
        'vehicleType': d['vehicle_type'].strip() or None, 'routeDetail': d['route_detail'].strip() or None,
        'mapsUrl': d['mapsUrl'].strip() or None, 'menuUrl': d['menuUrl'].strip() or None,
        'imageSource': d['image'].strip() or None, 'quickbooksCode': d['quickbooks_code'].strip() or None,
        'familyFriendly': d['family_friendly'].strip().upper() == 'TRUE', 'vegetarian': d['vegetarian'].strip().upper() == 'TRUE',
    }
    if not item['descriptionEn']: issues['sin_descripcion'].append(f'{sku} {name}')
    # Mismo nombre puede ser dos productos (p. ej. beach club "bote privado" vs "pasadía"): se distingue por subcategoría
    key = (sku, name, item['subcategorySlug'])
    if key in by_key:
        prev = by_key[key]; keep_new = (item['priceTier1Cop'] is not None) or prev['priceTier1Cop'] is None
        issues['duplicados_exactos'].append(f"{sku} {name}: se conservó la fila {'nueva' if keep_new else 'anterior'}")
        if keep_new: item['slug'] = prev['slug']; items[items.index(prev)] = item; by_key[key] = item
        continue
    base = item['slug']
    if base in by_slug:
        item['slug'] = f"{base}-{slugify(item['subcategorySlug'])}".strip('-')
        if item['slug'] in by_slug: item['slug'] = f"{item['slug']}-{slugify(sku)}"
        issues['mismo_nombre_distinto_producto'].append(f"{sku} {name} → {item['slug']}")
    by_slug[item['slug']] = item; by_key[key] = item; items.append(item)

names = collections.Counter(i['name'] for i in items)
for i in items:
    if names[i['name']] > 1:
        v = i['subcategorySlug'].split(',')[-1].strip()
        i['name'] = f"{i['name']} ({v.capitalize()})"; i['nameEs'] = f"{i['nameEs']} ({v.capitalize()})"
json.dump({'source': 'Concierge Services - COL/MEX', 'currency': 'COP', 'items': items}, open(dst, 'w'), ensure_ascii=False, indent=1)
print(f'{len(items)} items → {dst}')
print('con precio:', sum(1 for i in items if i['priceTier1Cop']), '| a cotizar/PDF:', sum(1 for i in items if i['priceNote']), '| sin precio:', sum(1 for i in items if not i['priceTier1Cop'] and not i['priceNote']))
print(collections.Counter(i['kind'] for i in items), collections.Counter(i['pricingUnit'] for i in items))
for k, v in issues.items(): print(k, len(v), *v[:8], sep='\n  ')
