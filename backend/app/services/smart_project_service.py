"""Dynamic evaluation of smart projects against visible trips and personal
place marks (residence / frequent visits).

Rules are stored on `Project.smart_rules` and evaluated on read so results
stay fresh automatically as trips or marks are added, edited, or removed."""
from collections import defaultdict
from datetime import date
import logging
import unicodedata
from typing import Optional

from sqlalchemy.orm import Session, joinedload

from app.models import Place, PlaceType, Project, Trip, User, UserPlace
from app.schemas import (
    SmartFilterOptionsResponse,
    SmartPlaceRelationSummary,
    SmartProjectItem,
    SmartProjectRules,
    SmartProjectSummary,
    SmartScope,
)
from app.serializers import to_trip_list_responses
from app.services import place_service, visibility_service

logger = logging.getLogger(__name__)

# Canonical continent labels in pt-PT.
CONTINENTS: list[str] = [
    "Europa",
    "América",
    "Ásia",
    "África",
    "Oceânia",
    "Antártida",
]

# Maps `group_by` / scope administrative levels to the corresponding PlaceType.
LEVEL_TO_PLACE_TYPE: dict[str, PlaceType] = {
    "country": PlaceType.COUNTRY,
    "region": PlaceType.REGION,
    "province": PlaceType.PROVINCE,
    "municipality": PlaceType.MUNICIPALITY,
}

# Max administrative places resolved via Nominatim in a single request so a
# first load with many uncached countries never stalls on the 1 req/s policy.
MAX_LIVE_ADMIN_RESOLUTIONS = 6


def _norm(value: str) -> str:
    """Accent- and case-folded string for matching Nominatim hierarchy values."""
    decomposed = unicodedata.normalize("NFD", value.strip().casefold())
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


# Static country -> continent table covering Portuguese, Spanish, English and
# native Nominatim names. Normalised at import time for O(1) lookups.
_RAW_CONTINENT_COUNTRIES: dict[str, list[str]] = {
    "Europa": [
        "Albania", "Albânia", "Shqipëria",
        "Andorra",
        "Austria", "Áustria", "Österreich",
        "Belarus", "Bielorrússia", "Bielorrusia", "Беларусь",
        "Belgium", "Bélgica", "België", "Belgique", "Belgien",
        "Bosnia and Herzegovina", "Bósnia e Herzegovina", "Bosnia y Herzegovina", "Bosna i Hercegovina",
        "Bulgaria", "Bulgária", "България",
        "Croatia", "Croácia", "Croacia", "Hrvatska",
        "Cyprus", "Chipre", "Κύπρος", "Kıbrıs",
        "Czechia", "Czech Republic", "Chéquia", "República Checa", "Česko",
        "Denmark", "Dinamarca", "Danmark",
        "Estonia", "Estónia", "Estônia", "Eesti",
        "Faroe Islands", "Ilhas Faroé", "Føroyar",
        "Finland", "Finlândia", "Finlandia", "Suomi",
        "France", "França", "Francia",
        "Germany", "Alemanha", "Alemania", "Deutschland",
        "Gibraltar",
        "Greece", "Grécia", "Grecia", "Ελλάδα", "Hellas",
        "Hungary", "Hungria", "Hungría", "Magyarország",
        "Iceland", "Islândia", "Islandia", "Ísland",
        "Ireland", "Irlanda", "Éire",
        "Italy", "Itália", "Italia",
        "Kosovo", "Kosova",
        "Latvia", "Letónia", "Letonia", "Latvija",
        "Liechtenstein",
        "Lithuania", "Lituânia", "Lituania", "Lietuva",
        "Luxembourg", "Luxemburgo", "Lëtzebuerg",
        "Malta",
        "Moldova", "Moldávia", "Moldavia",
        "Monaco", "Mónaco", "Mônaco",
        "Montenegro", "Crna Gora",
        "Netherlands", "Países Baixos", "Países Bajos", "Holanda", "Nederland",
        "North Macedonia", "Macedónia do Norte", "Macedonia del Norte", "Северна Македонија",
        "Norway", "Noruega", "Norge", "Noreg",
        "Poland", "Polónia", "Polonia", "Polska",
        "Portugal",
        "Romania", "Roménia", "Rumanía", "Rumania", "România",
        "Russia", "Rússia", "Rusia", "Россия", "Russian Federation",
        "San Marino", "São Marinho",
        "Serbia", "Sérvia", "Serbia", "Србија",
        "Slovakia", "Eslováquia", "Eslovaquia", "Slovensko",
        "Slovenia", "Eslovénia", "Eslovenia", "Slovenija",
        "Spain", "Espanha", "España", "Espanya",
        "Sweden", "Suécia", "Suecia", "Sverige",
        "Switzerland", "Suíça", "Suiza", "Schweiz", "Suisse", "Svizzera",
        "Turkey", "Turquia", "Turquía", "Türkiye",
        "Ukraine", "Ucrânia", "Ucrania", "Україна",
        "United Kingdom", "Reino Unido", "UK", "Great Britain", "Grã-Bretanha",
        "Vatican City", "Cidade do Vaticano", "Vaticano", "Città del Vaticano",
    ],
    "América": [
        "Antigua and Barbuda", "Antígua e Barbuda",
        "Argentina",
        "Bahamas",
        "Barbados",
        "Belize",
        "Bolivia", "Bolívia",
        "Brazil", "Brasil",
        "Canada", "Canadá",
        "Chile",
        "Colombia", "Colômbia",
        "Costa Rica",
        "Cuba",
        "Dominica",
        "Dominican Republic", "República Dominicana",
        "Ecuador", "Equador",
        "El Salvador",
        "Greenland", "Gronelândia", "Groenlandia", "Kalaallit Nunaat",
        "Grenada", "Granada",
        "Guatemala",
        "Guyana", "Guiana",
        "Haiti",
        "Honduras",
        "Jamaica",
        "Mexico", "México",
        "Nicaragua", "Nicarágua",
        "Panama", "Panamá",
        "Paraguay", "Paraguai",
        "Peru", "Perú",
        "Puerto Rico", "Porto Rico",
        "Saint Kitts and Nevis", "São Cristóvão e Neves",
        "Saint Lucia", "Santa Lúcia",
        "Saint Vincent and the Grenadines", "São Vicente e Granadinas",
        "Suriname",
        "Trinidad and Tobago", "Trindade e Tobago",
        "United States", "United States of America", "Estados Unidos", "Estados Unidos da América", "EUA", "USA",
        "Uruguay", "Uruguai",
        "Venezuela",
    ],
    "Ásia": [
        "Afghanistan", "Afeganistão", "Afganistán",
        "Armenia", "Arménia", "Armenia", "Հայաստան",
        "Azerbaijan", "Azerbaijão", "Azerbaiyán", "Azərbaycan",
        "Bahrain", "Barém", "Bahrein",
        "Bangladesh", "Bangladeche",
        "Bhutan", "Butão", "Bután",
        "Brunei",
        "Cambodia", "Camboja", "Camboya",
        "China", "中国", "People's Republic of China",
        "Georgia", "Geórgia", "საქართველო",
        "Hong Kong", "香港",
        "India", "Índia", "भारत",
        "Indonesia", "Indonésia",
        "Iran", "Irão", "Irán", "ایران",
        "Iraq", "Iraque", "Irak",
        "Israel", "ישראל",
        "Japan", "Japão", "Japón", "日本",
        "Jordan", "Jordânia", "Jordania", "الأردن",
        "Kazakhstan", "Cazaquistão", "Kazajistán", "Қазақстан",
        "Kuwait", "Koweit",
        "Kyrgyzstan", "Quirguistão", "Kirguistán",
        "Laos",
        "Lebanon", "Líbano", "لبنان",
        "Macau", "Macao", "澳門",
        "Malaysia", "Malásia", "Malasia",
        "Maldives", "Maldivas",
        "Mongolia", "Mongólia", "Монгол улс",
        "Myanmar", "Birmânia", "Birmania",
        "Nepal", "नेपाल",
        "North Korea", "Coreia do Norte", "Corea del Norte",
        "Oman", "Omã", "Omán",
        "Pakistan", "Paquistão", "Pakistán",
        "Palestine", "Palestina", "Palestinian Territory",
        "Philippines", "Filipinas", "Pilipinas",
        "Qatar", "Catar",
        "Saudi Arabia", "Arábia Saudita", "Arabia Saudita", "السعودية",
        "Singapore", "Singapura",
        "South Korea", "Coreia do Sul", "Corea del Sur", "대한민국",
        "Sri Lanka",
        "Syria", "Síria", "Siria",
        "Taiwan", "臺灣", "台灣",
        "Tajikistan", "Tajiquistão", "Tayikistán",
        "Thailand", "Tailândia", "Tailandia", "ประเทศไทย",
        "Timor-Leste", "East Timor", "Timor Leste",
        "Turkmenistan", "Turquemenistão", "Turkmenistán",
        "United Arab Emirates", "Emirados Árabes Unidos", "Emiratos Árabes Unidos", "الإمارات العربية المتحدة",
        "Uzbekistan", "Uzbequistão", "Uzbekistán", "Oʻzbekiston",
        "Vietnam", "Vietname", "Việt Nam",
        "Yemen", "Iémen", "Iêmen",
    ],
    "África": [
        "Algeria", "Argélia", "Argelia", "الجزائر",
        "Angola",
        "Benin", "Benim",
        "Botswana", "Botsuana",
        "Burkina Faso",
        "Burundi",
        "Cabo Verde", "Cape Verde",
        "Cameroon", "Camarões", "Camerún", "Cameroun",
        "Central African Republic", "República Centro-Africana",
        "Chad", "Chade", "Tchad",
        "Comoros", "Comores",
        "Congo", "Republic of the Congo", "República do Congo",
        "Democratic Republic of the Congo", "República Democrática do Congo", "DR Congo",
        "Côte d'Ivoire", "Ivory Coast", "Costa do Marfim", "Costa de Marfil",
        "Djibouti", "Jibuti",
        "Egypt", "Egito", "Egipto", "مصر",
        "Equatorial Guinea", "Guiné Equatorial", "Guinea Ecuatorial",
        "Eritrea", "Eritreia",
        "Eswatini", "Essuatíni", "Swaziland",
        "Ethiopia", "Etiópia", "Etiopía", "ኢትዮጵያ",
        "Gabon", "Gabão", "Gabón",
        "Gambia", "Gâmbia",
        "Ghana", "Gana",
        "Guinea", "Guiné", "Guinée",
        "Guinea-Bissau", "Guiné-Bissau",
        "Kenya", "Quénia", "Kenia",
        "Lesotho", "Lesoto",
        "Liberia", "Libéria",
        "Libya", "Líbia", "Libia",
        "Madagascar", "Madagáscar",
        "Malawi", "Maláui",
        "Mali",
        "Mauritania", "Mauritânia",
        "Mauritius", "Maurícia", "Mauricio", "Maurice",
        "Morocco", "Marrocos", "Marruecos", "Maroc", "المغرب",
        "Mozambique", "Moçambique",
        "Namibia", "Namíbia",
        "Niger", "Níger",
        "Nigeria", "Nigéria",
        "Rwanda", "Ruanda",
        "São Tomé and Príncipe", "São Tomé e Príncipe",
        "Senegal", "Sénégal",
        "Seychelles", "Seicheles",
        "Sierra Leone", "Serra Leoa",
        "Somalia", "Somália",
        "South Africa", "África do Sul", "Sudáfrica",
        "South Sudan", "Sudão do Sul",
        "Sudan", "Sudão", "Sudán",
        "Tanzania", "Tanzânia",
        "Togo",
        "Tunisia", "Tunísia", "Túnez", "Tunisie", "تونس",
        "Uganda",
        "Zambia", "Zâmbia",
        "Zimbabwe", "Zimbábue", "Zimbabué",
    ],
    "Oceânia": [
        "Australia", "Austrália",
        "Fiji",
        "French Polynesia", "Polinésia Francesa",
        "Kiribati",
        "Marshall Islands", "Ilhas Marshall",
        "Micronesia", "Micronésia",
        "Nauru",
        "New Caledonia", "Nova Caledónia",
        "New Zealand", "Nova Zelândia", "Nueva Zelanda", "Aotearoa",
        "Palau",
        "Papua New Guinea", "Papua-Nova Guiné",
        "Samoa",
        "Solomon Islands", "Ilhas Salomão",
        "Tonga",
        "Tuvalu",
        "Vanuatu",
    ],
    "Antártida": [
        "Antarctica", "Antártida", "Antártica",
    ],
}

COUNTRY_TO_CONTINENT: dict[str, str] = {
    _norm(name): continent
    for continent, names in _RAW_CONTINENT_COUNTRIES.items()
    for name in names
}


def country_to_continent(country: Optional[str]) -> Optional[str]:
    """Return the canonical pt-PT continent name for a country label, or None."""
    if not country:
        return None
    norm = _norm(country)
    if norm in COUNTRY_TO_CONTINENT:
        return COUNTRY_TO_CONTINENT[norm]
    # Nominatim occasionally returns bilingual names like "België / Belgique / Belgien".
    for sep in (" / ", "/", " - "):
        if sep in country:
            for part in country.split(sep):
                hit = COUNTRY_TO_CONTINENT.get(_norm(part))
                if hit:
                    return hit
    return None


def parse_rules(raw: Optional[dict]) -> SmartProjectRules:
    if not raw:
        return SmartProjectRules()
    return SmartProjectRules.model_validate(raw)


def _extract_place_level_value(place: Place, level: str) -> Optional[str]:
    """Return the place's value for an administrative level (`country`,
    `region`, `province`, `municipality`), checking the place's own name when
    the place itself IS that level, then `place.hierarchy`."""
    target_type = LEVEL_TO_PLACE_TYPE.get(level)
    if target_type is not None and place.place_type == target_type:
        return place.name
    hierarchy = place.hierarchy or {}
    val = hierarchy.get(level)
    if val:
        return str(val)
    # Cities/towns often match municipality-level queries when Nominatim puts
    # the city name only in `Place.name` without repeating it in `municipality`.
    if level == "municipality" and place.place_type == PlaceType.TOWN:
        return place.name
    return None


def _place_matches_scope(place: Place, scope: SmartScope) -> bool:
    target = _norm(scope.value)
    if scope.level == "continent":
        if place.place_type == PlaceType.CONTINENT:
            return _norm(place.name) == target
        country = _extract_place_level_value(place, "country")
        continent = country_to_continent(country)
        return continent is not None and _norm(continent) == target

    val = _extract_place_level_value(place, scope.level)
    return val is not None and _norm(val) == target


def _place_matches_rules(place: Place, rules: SmartProjectRules) -> bool:
    if rules.place_types and place.place_type not in rules.place_types:
        return False
    if rules.scopes and not any(_place_matches_scope(place, s) for s in rules.scopes):
        return False
    return True


def _trip_matches_rules(trip: Trip, rules: SmartProjectRules) -> bool:
    if rules.year_from is not None and trip.end_date.year < rules.year_from:
        return False
    if rules.year_to is not None and trip.start_date.year > rules.year_to:
        return False

    if rules.user_ids or rules.companion_names:
        trip_user_ids = {trip.creator_id} | {p.id for p in trip.participants}
        companion_tokens = [
            _norm(part)
            for part in (trip.companions_text or "").split(",")
            if part.strip()
        ]
        checks: list[bool] = []
        for uid in rules.user_ids:
            checks.append(uid in trip_user_ids)
        for cname in rules.companion_names:
            needle = _norm(cname)
            checks.append(any(needle in tok for tok in companion_tokens))

        if rules.person_match == "all":
            if not all(checks):
                return False
        else:
            if not any(checks):
                return False

    return True


def _user_places_compatible_with_person_filter(user: User, rules: SmartProjectRules) -> bool:
    """UserPlace marks belong to the viewer and carry no companions. They are
    included whenever the person filter does not require companions or other
    users exclusively."""
    if not rules.user_ids and not rules.companion_names:
        return True
    if rules.person_match == "all":
        return not rules.companion_names and rules.user_ids == [user.id]
    # person_match == "any": viewer's own marks qualify if viewer is in user_ids.
    return user.id in rules.user_ids


def _user_place_matches_years(up: UserPlace, rules: SmartProjectRules) -> bool:
    if rules.year_from is None and rules.year_to is None:
        return True
    if up.year_from is None and up.year_to is None:
        return False
    if rules.year_from is not None and up.year_to is not None and up.year_to < rules.year_from:
        return False
    if rules.year_to is not None and up.year_from is not None and up.year_from > rules.year_to:
        return False
    return True


def _find_cached_admin_place(
    cached_by_norm: dict[str, Place],
    name: str,
) -> Optional[Place]:
    return cached_by_norm.get(_norm(name))


async def _resolve_admin_place(
    db: Session,
    name: str,
    target_type: PlaceType,
    country_hint: Optional[str] = None,
) -> Optional[Place]:
    """Look up an administrative entity (country/region/province/municipality)
    on Nominatim and persist it in the local `places` cache with its polygon so
    subsequent smart-project views are instant."""
    query = f"{name}, {country_hint}" if country_hint and target_type != PlaceType.COUNTRY else name
    try:
        candidates = await place_service.search_nominatim(query, limit=5)
    except Exception:
        logger.debug("Smart project admin lookup failed for %r", query, exc_info=True)
        return None

    exact_type = [c for c in candidates if c.place_type == target_type]
    chosen = exact_type[0] if exact_type else (candidates[0] if candidates else None)
    if not chosen:
        return None

    place, _ = place_service.get_or_create_place(
        db,
        osm_type=chosen.osm_type,
        osm_id=chosen.osm_id,
        name=chosen.name,
        place_type=chosen.place_type,
        hierarchy=chosen.hierarchy,
        lat=chosen.lat,
        lon=chosen.lon,
    )
    try:
        await place_service.ensure_places_polygons(db, [place])
        db.refresh(place)
    except Exception:
        logger.debug("Polygon fetch failed for smart admin place %r", place.name, exc_info=True)
    return place


async def evaluate_smart_project(
    db: Session,
    user: User,
    project: Project,
    resolve_missing_admin: bool = True,
) -> SmartProjectSummary:
    """Evaluate a smart project's rules against the viewer's visible trips and
    personal place marks, returning grouped items, summary metrics and map data."""
    rules = parse_rules(project.smart_rules)
    visible_trips = visibility_service.get_visible_trips(db, user)
    matched_trips = [t for t in visible_trips if _trip_matches_rules(t, rules)]

    # Viewer's personal marks (residence / frequent visits), when compatible.
    viewer_marks_by_place: dict[int, UserPlace] = {}
    if _user_places_compatible_with_person_filter(user, rules):
        user_places = (
            db.query(UserPlace)
            .options(joinedload(UserPlace.place))
            .filter(UserPlace.user_id == user.id)
            .all()
        )
        for up in user_places:
            if up.place and _user_place_matches_years(up, rules) and _place_matches_rules(up.place, rules):
                viewer_marks_by_place[up.place_id] = up

    # Collect matching (group_key -> accumulator) entries.
    if rules.group_by == "places":
        return _build_places_summary(db, user, rules, matched_trips, viewer_marks_by_place)

    return await _build_grouped_summary(
        db,
        user,
        rules,
        matched_trips,
        viewer_marks_by_place,
        resolve_missing_admin=resolve_missing_admin,
    )


def _build_places_summary(
    db: Session,
    user: User,
    rules: SmartProjectRules,
    matched_trips: list[Trip],
    viewer_marks_by_place: dict[int, UserPlace],
) -> SmartProjectSummary:
    places_by_id: dict[int, Place] = {}
    trips_by_place: dict[int, dict[int, Trip]] = defaultdict(dict)
    all_matched_trip_ids: set[int] = set()
    years: list[int] = []

    for trip in matched_trips:
        trip_contributed = False
        for tp in trip.places:
            place = tp.place
            if not place or not _place_matches_rules(place, rules):
                continue
            places_by_id[place.id] = place
            trips_by_place[place.id][trip.id] = trip
            trip_contributed = True
        if trip_contributed:
            all_matched_trip_ids.add(trip.id)
            years.append(trip.start_date.year)
            years.append(trip.end_date.year)

    for place_id, up in viewer_marks_by_place.items():
        places_by_id[place_id] = up.place
        if up.year_from is not None:
            years.append(up.year_from)
        if up.year_to is not None:
            years.append(up.year_to)

    # Serialise every referenced trip once to avoid redundant project-visibility queries.
    unique_trips = {
        t.id: t
        for trip_map in trips_by_place.values()
        for t in trip_map.values()
    }
    trip_dtos = {
        dto.id: dto
        for dto in to_trip_list_responses(db, user, list(unique_trips.values()))
    }

    items: list[SmartProjectItem] = []
    for place_id, place in places_by_id.items():
        place_trips = sorted(
            trips_by_place[place_id].values(),
            key=lambda t: (t.end_date, t.start_date, t.id),
            reverse=True,
        )
        last_visited = place_trips[0].end_date if place_trips else None
        up = viewer_marks_by_place.get(place_id)
        relation = (
            SmartPlaceRelationSummary(kind=up.kind, year_from=up.year_from, year_to=up.year_to)
            if up
            else None
        )
        items.append(
            SmartProjectItem(
                key=f"place:{place.id}",
                name=place.name,
                place_id=place.id,
                place_type=place.place_type,
                hierarchy=place.hierarchy,
                lat=place.lat,
                lon=place.lon,
                polygon=place.polygon,
                trip_count=len(place_trips),
                last_visited_at=last_visited,
                trips=[trip_dtos[t.id] for t in place_trips],
                relation=relation,
            )
        )

    items.sort(
        key=lambda i: (
            i.last_visited_at or date.min,
            i.trip_count,
            _norm(i.name),
        ),
        reverse=True,
    )

    return SmartProjectSummary(
        item_count=len(items),
        trip_count=len(all_matched_trip_ids),
        min_year=min(years) if years else None,
        max_year=max(years) if years else None,
        items=items,
    )


async def _build_grouped_summary(
    db: Session,
    user: User,
    rules: SmartProjectRules,
    matched_trips: list[Trip],
    viewer_marks_by_place: dict[int, UserPlace],
    resolve_missing_admin: bool = True,
) -> SmartProjectSummary:
    level = rules.group_by
    target_type = LEVEL_TO_PLACE_TYPE[level]

    group_names: dict[str, str] = {}
    group_trips: dict[str, dict[int, Trip]] = defaultdict(dict)
    group_child_places: dict[str, list[Place]] = defaultdict(list)
    group_direct_place: dict[str, Place] = {}
    group_relation: dict[str, UserPlace] = {}
    group_country_hint: dict[str, str] = {}
    all_matched_trip_ids: set[int] = set()
    years: list[int] = []

    def register_place(place: Place) -> Optional[str]:
        raw_name = _extract_place_level_value(place, level)
        if not raw_name:
            return None
        key = _norm(raw_name)
        group_names.setdefault(key, raw_name)
        if place.place_type == target_type:
            group_direct_place.setdefault(key, place)
        group_child_places[key].append(place)
        country = _extract_place_level_value(place, "country")
        if country:
            group_country_hint.setdefault(key, country)
        return key

    for trip in matched_trips:
        trip_contributed = False
        for tp in trip.places:
            place = tp.place
            if not place or not _place_matches_rules(place, rules):
                continue
            key = register_place(place)
            if key is not None:
                group_trips[key][trip.id] = trip
                trip_contributed = True
        if trip_contributed:
            all_matched_trip_ids.add(trip.id)
            years.append(trip.start_date.year)
            years.append(trip.end_date.year)

    for up in viewer_marks_by_place.values():
        key = register_place(up.place)
        if key is not None:
            # Keep the most informative relation (residence wins over frequent).
            existing = group_relation.get(key)
            if existing is None or (up.kind.value == "residence" and existing.kind.value != "residence"):
                group_relation[key] = up
            if up.year_from is not None:
                years.append(up.year_from)
            if up.year_to is not None:
                years.append(up.year_to)

    # Load all cached places of the target administrative type once to avoid N queries.
    cached_admin_places = db.query(Place).filter(Place.place_type == target_type).all()
    cached_by_norm: dict[str, Place] = {_norm(p.name): p for p in cached_admin_places}

    unique_trips = {
        t.id: t
        for trip_map in group_trips.values()
        for t in trip_map.values()
    }
    trip_dtos = {
        dto.id: dto
        for dto in to_trip_list_responses(db, user, list(unique_trips.values()))
    }

    live_lookups = 0
    items: list[SmartProjectItem] = []
    for key, display_name in group_names.items():
        admin_place = group_direct_place.get(key) or _find_cached_admin_place(cached_by_norm, display_name)
        if admin_place is None and resolve_missing_admin and live_lookups < MAX_LIVE_ADMIN_RESOLUTIONS:
            live_lookups += 1
            admin_place = await _resolve_admin_place(
                db,
                display_name,
                target_type,
                country_hint=group_country_hint.get(key),
            )
            if admin_place is not None:
                cached_by_norm[_norm(admin_place.name)] = admin_place

        if admin_place is not None:
            place_id = admin_place.id
            lat = admin_place.lat
            lon = admin_place.lon
            polygon = admin_place.polygon
            hierarchy = admin_place.hierarchy
        else:
            # Offline/rate-limit fallback: centroid of the visited child places
            # so the group still appears accurately on the map.
            children = group_child_places[key]
            place_id = None
            lat = sum(c.lat for c in children) / len(children) if children else None
            lon = sum(c.lon for c in children) / len(children) if children else None
            polygon = None
            hierarchy = {"country": group_country_hint[key]} if key in group_country_hint and level != "country" else None

        trips_for_group = sorted(
            group_trips[key].values(),
            key=lambda t: (t.end_date, t.start_date, t.id),
            reverse=True,
        )
        last_visited = trips_for_group[0].end_date if trips_for_group else None
        up = group_relation.get(key)
        relation = (
            SmartPlaceRelationSummary(kind=up.kind, year_from=up.year_from, year_to=up.year_to)
            if up
            else None
        )
        items.append(
            SmartProjectItem(
                key=f"{level}:{key}",
                name=display_name,
                place_id=place_id,
                place_type=target_type,
                hierarchy=hierarchy,
                lat=lat,
                lon=lon,
                polygon=polygon,
                trip_count=len(trips_for_group),
                last_visited_at=last_visited,
                trips=[trip_dtos[t.id] for t in trips_for_group],
                relation=relation,
            )
        )

    items.sort(
        key=lambda i: (
            i.last_visited_at or date.min,
            i.trip_count,
            _norm(i.name),
        ),
        reverse=True,
    )

    return SmartProjectSummary(
        item_count=len(items),
        trip_count=len(all_matched_trip_ids),
        min_year=min(years) if years else None,
        max_year=max(years) if years else None,
        items=items,
    )


def get_filter_options(db: Session, user: User) -> SmartFilterOptionsResponse:
    """Distinct administrative scope values present across places relevant to
    the viewer (visible trips + personal marks), plus the static continent list."""
    visible_trips = visibility_service.get_visible_trips(db, user)
    places: list[Place] = []
    seen_place_ids: set[int] = set()

    for trip in visible_trips:
        for tp in trip.places:
            if tp.place and tp.place.id not in seen_place_ids:
                seen_place_ids.add(tp.place.id)
                places.append(tp.place)

    user_places = (
        db.query(UserPlace)
        .options(joinedload(UserPlace.place))
        .filter(UserPlace.user_id == user.id)
        .all()
    )
    for up in user_places:
        if up.place and up.place.id not in seen_place_ids:
            seen_place_ids.add(up.place.id)
            places.append(up.place)

    buckets: dict[str, dict[str, str]] = {
        "country": {},
        "region": {},
        "province": {},
        "municipality": {},
    }
    for place in places:
        for level in buckets:
            val = _extract_place_level_value(place, level)
            if val:
                buckets[level].setdefault(_norm(val), val)

    return SmartFilterOptionsResponse(
        continents=list(CONTINENTS),
        countries=sorted(buckets["country"].values(), key=_norm),
        regions=sorted(buckets["region"].values(), key=_norm),
        provinces=sorted(buckets["province"].values(), key=_norm),
        municipalities=sorted(buckets["municipality"].values(), key=_norm),
    )
