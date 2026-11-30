"""Constants and the house map for the Home dashboard.

The entity map below is specific to this house. It is the single source of
truth for the rules engine (``rules.py``) and, from phase 2, the panel.
"""

from __future__ import annotations

from .rules import DoorConfig, HouseConfig, NamedEntity

DOMAIN = "home_dashboard"
NAME = "Home Dashboard"

SIGNAL_UPDATED = f"{DOMAIN}_updated"  # suffixed with the config entry id
ENGINE_KEY = f"{DOMAIN}_engine"

# Recompute at least this often so age-based severities (garage open 15 min,
# car unlocked 10 min) and the time-of-day context advance without a state change.
REFRESH_INTERVAL_SECONDS = 60
# Coalesce bursts of state changes (e.g. a routine flipping 20 lights).
DEBOUNCE_SECONDS = 1.0

# Lights the Sleep routine (script.lights_off) turns off are curated with this label.
SLEEP_LIGHTS_LABEL = "routine_whole_house_off"

# Config entry key: the person entities whose presence counts (chosen in the UI,
# so no personal names live in this public repository).
CONF_PEOPLE = "people"

HOUSE = HouseConfig(
    people=(),  # filled at setup from the config entry (CONF_PEOPLE)
    alarm="alarm_control_panel.home_alarm",
    sun_dawn="sensor.home2_sun_dawn",
    sun_dusk="sensor.home2_sun_dusk",
    sun="sun.sun",
    awake="input_boolean.main_bedroom_awake",
    doors=(
        DoorConfig(
            "front",
            "Front door",
            locks=(
                ("lock.front_hallway_front_door_ble", "Yale BLE"),
                ("lock.front_hallway_front_door", "August"),
                ("lock.front_hallway_front_door_homekit", "HomeKit"),
            ),
            contacts=(
                "binary_sensor.front_hallway_front_door_ble_state",
                "binary_sensor.front_hallway_front_door_state",
            ),
        ),
        DoorConfig(
            "back",
            "Back door",
            locks=(("lock.mud_room_back_door_ble", "Yale BLE"), ("lock.mud_room_back_door", "August")),
            contacts=("binary_sensor.mud_room_back_door_sensor",),
        ),
        DoorConfig(
            "basement",
            "Basement door",
            locks=(("lock.basement_door_ble", "Yale BLE"), ("lock.basement_door", "August")),
            contacts=("binary_sensor.basement_door_sensor",),
        ),
        DoorConfig(
            "garage_entry",
            "Garage entry",
            locks=(("lock.garage_garage_door_lock", "Matter"),),
            contacts=("binary_sensor.garage_garage_door_sensor",),
        ),
    ),
    garages=(
        NamedEntity("cover.garage_main_garage_door", "Main garage", extra="main"),
        NamedEntity("cover.workshop_garage_door", "Shop garage", extra="shop"),
    ),
    openings=(
        NamedEntity("binary_sensor.kitchen_patio_door_sensor", "Patio door"),
        NamedEntity("binary_sensor.living_room_main_floor_deck_door_sensor", "Deck door"),
        NamedEntity("binary_sensor.mud_room_door_sensor", "Mud room door"),
    ),
    dog_door="binary_sensor.mud_room_dog_door_sensor",
    safety=(
        NamedEntity("binary_sensor.living_room_smoke_and_co_alarm_smoke", "Smoke", icon="mdi:fire-alert"),
        NamedEntity("binary_sensor.living_room_smoke_and_co_alarm_co", "Carbon monoxide", icon="mdi:molecule-co"),
        NamedEntity(
            "binary_sensor.living_room_glassbreak_sensor", "Glass break (living room)", icon="mdi:window-shutter-alert"
        ),
        NamedEntity(
            "binary_sensor.basement_glassbreak_sensor", "Glass break (basement)", icon="mdi:window-shutter-alert"
        ),
    ),
    car_lock="lock.garage_rav4",
    car_tracker="device_tracker.garage_rav4_current_location",
    car_auto_lock_flag="input_boolean.rav4_auto_lock_enabled",
    laundry=(
        NamedEntity("sensor.laundry_room_washer_run_status", "Washer", icon="mdi:washing-machine"),
        NamedEntity("sensor.laundry_room_dryer_run_status", "Dryer", icon="mdi:tumble-dryer"),
    ),
    # SmartHQ run_status values seen: ACTIVE, PAUSED, ENDOFCYCLE, IDLE, STANDBY.
    # time_remaining goes stale after a cycle, so only run_status is trusted.
    laundry_done_states=frozenset({"ENDOFCYCLE"}),
    vacuums=(
        NamedEntity("vacuum.mud_room_vacuum", "Main floor vacuum"),
        NamedEntity("vacuum.upstairs_hallway_upstairs_vacuum", "Upstairs vacuum"),
        NamedEntity("vacuum.basement_vacuum", "Basement vacuum"),
    ),
    shade_automation="input_boolean.shade_automation",
    movie_mode="input_boolean.movie_mode",
    shade_wrapper_prefix="cover.shade_",
    bed_priming="binary_sensor.main_bedroom_eight_sleep_hub_need_priming",
    critical_battery_pattern=r"[._](lock|door|keypad|smoke|co_alarm)",
    critical_battery_exclude=r"rav4|vacuum",
)

# --------------------------------------------------------------------------- panel

PANEL_URL_PATH = "home-dashboard"
PANEL_TITLE = "Home"
PANEL_ICON = "mdi:home-variant"
PANEL_WEBCOMPONENT = "home-dashboard-panel"
PANEL_JS = "home-dashboard-panel.js"
STATIC_URL = f"/{DOMAIN}/static"
STATIC_REGISTERED_KEY = f"{DOMAIN}_static_registered"

# Integration entities the panel renders, by translation key. They are resolved
# to the actual entity ids from the registry when the panel registers (setup or
# reload), so a rename takes effect after reloading the integration.
PANEL_ENTITY_KEYS = {
    "security": "sensor",
    "attention": "sensor",
    "bedtime": "sensor",
    "context": "sensor",
    "security_problem": "binary_sensor",
}

# Until the Rooms/Climate/Security views ship (phase 3), these tabs open the
# existing dashboards.
PANEL_LAYOUT: dict = {
    "security": {"alarm": HOUSE.alarm, "path": "/security"},
    "rooms_path": "/testing-areas",
    "tabs": [
        {"key": "rooms", "name": "Rooms", "icon": "mdi:lightbulb-group-outline", "path": "/testing-areas"},
        {"key": "climate", "name": "Climate", "icon": "mdi:thermostat", "path": "/climate"},
        {"key": "security", "name": "Security", "icon": "mdi:shield-home-outline", "path": "/security"},
        {"key": "shades", "name": "Shades", "icon": "mdi:blinds-horizontal", "path": "/shades"},
    ],
    "links": [
        {"title": "Shades", "path": "/shades"},
        {"title": "Airzone", "path": "/airzone-schedules"},
        {"title": "Weather", "path": "/weather-wall"},
        {"title": "Casita RV", "path": "/casita-rv"},
        {"title": "Bambu Lab", "path": "/bambu-lab"},
        {"title": "Areas", "path": "/testing-areas"},
    ],
    "climate": {
        "path": "/climate",
        "zones": [
            {"name": "Upstairs", "entity_id": "climate.attic_upstairs_hvac"},
            {"name": "Main floor", "entity_id": "climate.basement_main_floor_hvac"},
            {"name": "Workshop", "entity_id": "climate.workshop_hvac"},
        ],
        "fireplaces": [
            {
                "name": "Living room fire",
                "entity_id": "climate.living_room_fireplace_mode",
                "switch": "switch.living_room_fireplace",
            },
            {
                "name": "Basement fire",
                "entity_id": "climate.basement_fireplace_thermostat",
                "switch": "switch.basement_fireplace_fireplace",
            },
        ],
        "radiant": [
            {"name": "Main bath floor", "entity_id": "climate.main_bathroom_radiant_heater_thermostat"},
            {"name": "Austin bath floor", "entity_id": "climate.austin_bathroom_radiant_heater_thermostat"},
            {"name": "Southwest bath floor", "entity_id": "climate.southwest_bathroom_radiant_heater_thermostat"},
        ],
        "bed": [
            {"name": "James's side", "entity_id": "climate.main_bedroom_james_eight_sleep_side_climate"},
            {"name": "Kyle's side", "entity_id": "climate.main_bedroom_kyle_eight_sleep_side_climate"},
        ],
        "outside": "sensor.kyle_office_weather_station_temperature",
        "away_schedule": "binary_sensor.is_away",
        "return_date": "input_datetime.return_home",
    },
    "weather": {
        # Open-Meteo forecast; the Ambient station supplies "now".
        "forecast": "weather.home",
        "condition": "weather.kyle_office_weather_station",
        "temperature": "sensor.kyle_office_weather_station_temperature",
        "feels_like": "sensor.kyle_office_weather_station_feels_like",
        "humidity": "sensor.kyle_office_weather_station_humidity",
        "wind": "sensor.kyle_office_weather_station_wind_speed",
        "gust_max": "sensor.kyle_office_weather_station_max_daily_gust",
        "rain_today": "sensor.kyle_office_weather_station_daily_rain",
        "snow_depth": "sensor.front_yard_snow_depth_sensor_snow_depth",
        "sunrise": "sensor.home2_sun_rising",
        "sunset": "sensor.home2_sun_setting",
        "full_path": "/weather-wall",
        "source_label": "Ambient station + Open-Meteo",
    },
}
