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
            # Aqara Smart Lock U400 over Matter (replaced the Yale lock 2026-12). It
            # exposes no door-position sensor, so the front door has no contact.
            locks=(("lock.front_hallway_front_door_lock", "Aqara"),),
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

# Everything the panel renders, besides the rules-engine entities. All views are
# custom and live inside the panel: /home-dashboard (Home) and the drill-in
# sub-dashboards /home-dashboard/<view>.
PANEL_LAYOUT: dict = {
    "views": [
        {"key": "rooms", "name": "Rooms", "icon": "mdi:lightbulb-group-outline"},
        {"key": "climate", "name": "Climate", "icon": "mdi:thermostat"},
        {"key": "security", "name": "Security", "icon": "mdi:shield-home-outline"},
        {"key": "shades", "name": "Shades", "icon": "mdi:blinds-horizontal"},
    ],
    # Separate dashboards that are not part of this one (opened in place).
    "links": [
        {"title": "Weather", "path": "/weather-wall", "icon": "mdi:weather-partly-cloudy"},
        {"title": "Casita RV", "path": "/casita-rv", "icon": "mdi:rv-truck"},
        {"title": "Bambu Lab", "path": "/bambu-lab", "icon": "mdi:printer-3d"},
    ],
    "rooms": {
        # Floors in display order; areas without lights, fans or playing media are skipped.
        "floors": [
            {
                "key": "upstairs",
                "name": "Upstairs",
                "areas": [
                    "main_bedroom",
                    "main_bathroom",
                    "james_office",
                    "kyle_s_office",
                    "austin_bedroom",
                    "austin_guest_bathroom",
                    "hallway",
                    "laundry_room",
                ],
            },
            {
                "key": "main_floor",
                "name": "Main",
                "areas": [
                    "kitchen",
                    "living_room",
                    "dining_room",
                    "pantry",
                    "stairs",
                    "guest_bedroom_1",
                    "southwest_bathroom",
                    "front_hallway",
                    "mud_room",
                    "garage",
                    "workshop",
                ],
            },
            {"key": "basement", "name": "Basement", "areas": ["basement", "rec_room", "lower_stairs", "wine_rack"]},
            {"key": "outside", "name": "Outside", "areas": ["front_yard", "back_yard"]},
        ],
        "pinned": ["kitchen"],
        # Lights that are parts of a group, device indicator LEDs, camera floodlights, etc.
        "exclude": r"camera_(cloud_)?light|lightstrip_\d|hue_light_\d|msr_2|lamp_output|x1_carbon|zwa_2|led_ring|^light\.rv_",
        "fan_exclude": r"x1_carbon|fireplace_fan",
        "temperature": {
            "main_bedroom": "sensor.main_bedroom_switchbot_hub_temperature",
            "james_office": "sensor.james_office_humidity_sensor_temperature",
            "basement": "sensor.basement_basement_presence_sensor_temperature",
            "living_room": "sensor.main_floor_temperature",
        },
    },
    "security": {
        "alarm": HOUSE.alarm,
        "garages": [{"name": g.name, "entity_id": g.entity_id} for g in HOUSE.garages],
        "openings": [{"name": o.name, "entity_id": o.entity_id} for o in HOUSE.openings],
        "dog_door": HOUSE.dog_door,
        "safety": [{"name": s.name, "entity_id": s.entity_id} for s in HOUSE.safety],
        "cameras": [
            {
                "name": "Front door",
                "snapshot": "camera.front_yard_front_door_doorbell_snapshot",
                "live": "camera.front_yard_front_door_doorbell_live_view",
                "featured": True,
            },
            {
                "name": "Front yard",
                "snapshot": "camera.front_yard_camera_snapshot",
                "live": "camera.front_yard_camera_live_view",
            },
            {
                "name": "Garage side",
                "snapshot": "camera.front_yard_garage_side_camera_snapshot",
                "live": "camera.front_yard_garage_side_camera_live_view",
            },
            {
                "name": "Back yard",
                "snapshot": "camera.back_yard_camera_snapshot",
                "live": "camera.back_yard_camera_live_view",
            },
            {
                "name": "Back yard 2",
                "snapshot": "camera.back_yard_camera_2_snapshot",
                "live": "camera.back_yard_camera_2_live_view",
            },
            {
                "name": "Deck side",
                "snapshot": "camera.back_yard_deck_side_camera_snapshot",
                "live": "camera.back_yard_deck_side_camera_live_view",
            },
            {
                "name": "Upper deck",
                "snapshot": "camera.back_yard_upper_deck_camera_snapshot",
                "live": "camera.back_yard_upper_deck_camera_live_view",
            },
            {"name": "Garage", "snapshot": "camera.garage_camera_snapshot", "live": "camera.garage_camera_live_view"},
            {"name": "Bird watch", "snapshot": "camera.front_yard_bird_watch", "live": "camera.front_yard_bird_watch"},
            {
                "name": "Main floor",
                "snapshot": "camera.living_room_main_floor_camera_snapshot",
                "live": "camera.living_room_main_floor_camera_live_view",
                "indoor": True,
            },
            {
                "name": "Upstairs",
                "snapshot": "camera.upstairs_hallway_upstairs_camera_snapshot",
                "live": "camera.upstairs_hallway_upstairs_camera_live_view",
                "indoor": True,
            },
            {
                "name": "Basement",
                "snapshot": "camera.basement_camera_snapshot",
                "live": "camera.basement_camera_live_view",
                "indoor": True,
            },
        ],
    },
    "climate": {
        # Embedded as-is: the Airzone schedules/zones card (hass-airzone-cloud-schedules).
        "airzone_panel": "airzone-schedules",
        "zones": [
            {"name": "Upstairs", "entity_id": "climate.attic_upstairs_hvac"},
            {"name": "Main floor", "entity_id": "climate.basement_main_floor_hvac"},
            {"name": "Workshop", "entity_id": "climate.workshop_hvac"},
        ],
        "fireplaces": [
            {
                "name": "Living room fireplace",
                "short": "Living room fire",
                "entity_id": "climate.living_room_fireplace_mode",
                "switch": "switch.living_room_fireplace",
                "flame": "number.living_room_fireplace_flame_height",
                "fan": "number.living_room_fireplace_fan_speed",
            },
            {
                "name": "Basement fireplace",
                "short": "Basement fire",
                "entity_id": "climate.basement_fireplace_thermostat",
                "switch": "switch.basement_fireplace_fireplace",
                "flame": "number.basement_fireplace_flame_height",
                "fan": "number.basement_fireplace_fan_speed",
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
        "air": [
            {
                "name": "Living room purifier",
                "entity_id": "fan.living_room_air_purifier",
                "pm25": "sensor.living_room_air_purifier_pm2_5",
            }
        ],
        "outside": "sensor.kyle_office_weather_station_temperature",
        "away_schedule": "binary_sensor.is_away",
        "return_date": "input_datetime.return_home",
    },
    "shades": {"panel": "shades"},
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
