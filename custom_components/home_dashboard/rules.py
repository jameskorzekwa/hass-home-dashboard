"""House rules engine: security verdict, attention items, bedtime checklist, context.

Pure Python with no Home Assistant imports so it can be unit-tested directly.
The integration feeds it a snapshot of the relevant entity states plus the
house configuration from ``const.py``; the results are exposed as entities and
rendered by the dashboard panel.

Design rules (approved with the owner, see README):

* Exceptions only: nothing is reported while things are normal.
* An unavailable or unknown sensor is reported as unknown, never as closed or
  locked.
* Severity rises after dusk and when nobody is home.
* The dog door is informational only and never raises an issue.
* Each item says whether the Sleep routine will resolve it, so the bedtime
  checklist can split "Needs you" from "Sleep will take care of".
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta, tzinfo
from enum import StrEnum
from typing import Any

BAD_STATES = frozenset({"unavailable", "unknown", "", "none", "None"})


class Severity(StrEnum):
    """Item severity, most severe first."""

    CRITICAL = "critical"
    ALERT = "alert"
    WARN = "warn"
    INFO = "info"


SEVERITY_RANK = {Severity.CRITICAL: 0, Severity.ALERT: 1, Severity.WARN: 2, Severity.INFO: 3}
LEVEL_OK = "ok"
LEVELS = (LEVEL_OK, Severity.INFO.value, Severity.WARN.value, Severity.ALERT.value, Severity.CRITICAL.value)


# --------------------------------------------------------------------------- inputs


@dataclass(frozen=True)
class EntityState:
    """The parts of a Home Assistant state the rules need."""

    state: str
    attributes: Mapping[str, Any] = field(default_factory=dict)
    last_changed: datetime | None = None


Snapshot = Mapping[str, EntityState]


@dataclass(frozen=True)
class DoorConfig:
    """A physical door that may have several lock entities and contact sensors."""

    key: str
    name: str
    locks: tuple[tuple[str, str], ...]  # (entity_id, source label)
    contacts: tuple[str, ...] = ()


@dataclass(frozen=True)
class NamedEntity:
    """An entity with a display name (and optional extra key)."""

    entity_id: str
    name: str
    icon: str = ""
    extra: str = ""


@dataclass(frozen=True)
class HouseConfig:
    """Everything house-specific the rules need."""

    people: tuple[NamedEntity, ...]
    alarm: str
    sun_dawn: str
    sun_dusk: str
    sun: str
    awake: str
    doors: tuple[DoorConfig, ...]
    garages: tuple[NamedEntity, ...]
    openings: tuple[NamedEntity, ...]
    dog_door: str
    safety: tuple[NamedEntity, ...]
    car_lock: str
    car_tracker: str
    car_auto_lock_flag: str
    laundry: tuple[NamedEntity, ...]
    laundry_done_states: frozenset[str]
    vacuums: tuple[NamedEntity, ...]
    shade_automation: str
    movie_mode: str
    shade_wrapper_prefix: str
    bed_priming: str
    critical_battery_pattern: str
    critical_battery_exclude: str
    garage_alert_after: timedelta = timedelta(minutes=15)
    garage_motion_grace: timedelta = timedelta(minutes=2)
    lock_motion_grace: timedelta = timedelta(seconds=60)
    opening_alert_after: timedelta = timedelta(minutes=10)
    car_unlocked_after: timedelta = timedelta(minutes=10)
    battery_warn_pct: float = 5
    battery_info_pct: float = 20
    late_start: time = time(21, 0)
    late_end: time = time(3, 0)
    morning_start: time = time(5, 0)
    morning_end: time = time(12, 0)

    def tracked_entities(self) -> set[str]:
        """Entity ids the rules read directly (dynamic sets are added by the caller)."""
        ids: set[str] = {
            self.alarm,
            self.sun_dawn,
            self.sun_dusk,
            self.sun,
            self.awake,
            self.dog_door,
            self.car_lock,
            self.car_tracker,
            self.car_auto_lock_flag,
            self.shade_automation,
            self.movie_mode,
            self.bed_priming,
        }
        for group in (self.people, self.garages, self.openings, self.safety, self.laundry, self.vacuums):
            ids.update(item.entity_id for item in group)
        for door in self.doors:
            ids.update(entity_id for entity_id, _ in door.locks)
            ids.update(door.contacts)
        return ids


# --------------------------------------------------------------------------- outputs


@dataclass(frozen=True)
class Action:
    """A service call the dashboard can offer to fix an item."""

    label: str
    domain: str
    service: str
    target: tuple[str, ...] = ()
    data: Mapping[str, Any] = field(default_factory=dict)
    confirm: bool = False

    def as_dict(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "label": self.label,
            "domain": self.domain,
            "service": self.service,
            "target": list(self.target),
            "data": dict(self.data),
            "confirm": self.confirm,
        }


@dataclass(frozen=True)
class Item:
    """One security issue or attention item."""

    key: str
    severity: Severity
    icon: str
    title: str
    detail: str = ""
    since: datetime | None = None
    action: Action | None = None
    sleep_handles: bool = False
    kind: str = "security"

    def as_dict(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "key": self.key,
            "severity": self.severity.value,
            "icon": self.icon,
            "title": self.title,
            "detail": self.detail,
            "since": self.since.isoformat() if self.since else None,
            "action": self.action.as_dict() if self.action else None,
            "sleep_handles": self.sleep_handles,
            "kind": self.kind,
        }


def _sort_items(items: Iterable[Item]) -> list[Item]:
    def key(item: Item) -> tuple[int, float]:
        return (SEVERITY_RANK[item.severity], -(item.since.timestamp() if item.since else 0))

    return sorted(items, key=key)


@dataclass(frozen=True)
class HouseContext:
    """Time-of-day and presence context."""

    now: datetime
    night: bool
    away: bool
    people_home: tuple[str, ...]
    alarm: str | None
    armed: bool
    late: bool
    morning: bool
    awake: bool
    now_hour: int = 12
    presence_known: bool = True

    @property
    def mode(self) -> str:
        """away | morning | bedtime | night | evening | day (drives the context card)."""
        if self.away:
            return "away"
        if self.morning:
            return "day" if self.awake else "morning"
        if self.late and not self.armed:
            return "bedtime"
        if self.late or (self.night and (self.armed or self.now_hour < 12)):
            return "night"
        if self.night:
            return "evening"
        return "day"

    def as_dict(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "night": self.night,
            "away": self.away,
            "people_home": list(self.people_home),
            "alarm": self.alarm,
            "armed": self.armed,
            "late": self.late,
            "morning": self.morning,
            "awake": self.awake,
            "presence_known": self.presence_known,
        }


@dataclass(frozen=True)
class DoorStatus:
    """Merged view of one physical door."""

    key: str
    name: str
    lock: str  # locked | unlocked | jammed | pending | unknown
    open: bool | None  # None when every contact is unavailable (or there is none)
    disagree: bool
    sources: tuple[tuple[str, str, str], ...]  # (label, entity_id, state)
    since: datetime | None

    def as_dict(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "key": self.key,
            "name": self.name,
            "lock": self.lock,
            "open": self.open,
            "disagree": self.disagree,
            "sources": [{"label": label, "entity_id": eid, "state": state} for label, eid, state in self.sources],
            "since": self.since.isoformat() if self.since else None,
        }


@dataclass(frozen=True)
class SecurityReport:
    """The security verdict."""

    level: str
    title: str
    subtitle: str
    issues: tuple[Item, ...]
    doors: tuple[DoorStatus, ...]
    stats: Mapping[str, Any]
    dog_door: Mapping[str, Any] | None
    safety_clear: bool

    def as_attributes(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "title": self.title,
            "subtitle": self.subtitle,
            "issues": [item.as_dict() for item in self.issues],
            "doors": [door.as_dict() for door in self.doors],
            "stats": dict(self.stats),
            "dog_door": dict(self.dog_door) if self.dog_door else None,
            "safety_clear": self.safety_clear,
        }


@dataclass(frozen=True)
class BedtimeReport:
    """Bedtime checklist."""

    active: bool
    needs_you: tuple[Item, ...]
    sleep_handles: tuple[Item, ...]
    lights_on: int
    lights_on_by_floor: Mapping[str, int]

    def as_attributes(self) -> dict[str, Any]:
        """Serialize for entity attributes."""
        return {
            "active": self.active,
            "needs_you": [item.as_dict() for item in self.needs_you],
            "sleep_handles": [item.as_dict() for item in self.sleep_handles],
            "lights_on": self.lights_on,
            "lights_on_by_floor": dict(self.lights_on_by_floor),
        }


@dataclass(frozen=True)
class HouseReport:
    """Everything the integration publishes."""

    context: HouseContext
    security: SecurityReport
    attention: tuple[Item, ...]
    bedtime: BedtimeReport


# --------------------------------------------------------------------------- helpers


def _state(snapshot: Snapshot, entity_id: str) -> EntityState | None:
    return snapshot.get(entity_id)


def _value(snapshot: Snapshot, entity_id: str) -> str | None:
    st = snapshot.get(entity_id)
    return st.state if st else None


def is_bad(value: str | None) -> bool:
    """True for missing, unavailable and unknown states."""
    return value is None or value in BAD_STATES


def _float(snapshot: Snapshot, entity_id: str) -> float | None:
    value = _value(snapshot, entity_id)
    if is_bad(value):
        return None
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _parse_dt(value: str | None) -> datetime | None:
    if is_bad(value):
        return None
    try:
        parsed = datetime.fromisoformat(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo is not None else None


def _since(snapshot: Snapshot, entity_id: str) -> datetime | None:
    st = snapshot.get(entity_id)
    return st.last_changed if st else None


def _age(ctx: HouseContext, since: datetime | None) -> timedelta:
    if since is None:
        return timedelta(0)
    return max(timedelta(0), ctx.now - since)


def _in_window(now_t: time, start: time, end: time) -> bool:
    if start <= end:
        return start <= now_t < end
    return now_t >= start or now_t < end


def _plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


ALARM_LABELS = {
    "disarmed": "Disarmed",
    "armed_home": "Armed home",
    "armed_away": "Armed away",
    "armed_night": "Armed night",
    "armed_vacation": "Armed vacation",
    "armed_custom_bypass": "Armed custom",
    "arming": "Arming",
    "disarming": "Disarming",
    "pending": "Pending",
    "triggered": "TRIGGERED",
}


def alarm_label(state: str | None) -> str:
    """Human label for an alarm state."""
    if is_bad(state):
        return "Alarm offline"
    return ALARM_LABELS.get(state or "", (state or "").replace("_", " ").capitalize())


# --------------------------------------------------------------------------- context


def build_context(snapshot: Snapshot, cfg: HouseConfig, now: datetime, tz: tzinfo) -> HouseContext:
    """Derive time-of-day and presence context."""
    local = now.astimezone(tz)
    dawn = _parse_dt(_value(snapshot, cfg.sun_dawn))
    dusk = _parse_dt(_value(snapshot, cfg.sun_dusk))
    if dawn and dusk and dawn.astimezone(tz).date() == local.date():
        night = now >= dusk or now < dawn
    elif not is_bad(_value(snapshot, cfg.sun)):
        night = _value(snapshot, cfg.sun) == "below_horizon"
    else:
        night = local.hour >= 18 or local.hour < 6
    home = tuple(p.entity_id for p in cfg.people if _value(snapshot, p.entity_id) == "home")
    presence_known = bool(cfg.people) and all(not is_bad(_value(snapshot, p.entity_id)) for p in cfg.people)
    # Away only when every configured person is known and none is home: an
    # unknown tracker must not trigger "nobody home" alerts.
    away = presence_known and not home
    alarm = _value(snapshot, cfg.alarm)
    armed = bool(alarm) and alarm.startswith("armed")
    return HouseContext(
        now=now,
        night=night,
        away=away,
        people_home=home,
        alarm=alarm,
        armed=armed,
        late=_in_window(local.time(), cfg.late_start, cfg.late_end),
        morning=_in_window(local.time(), cfg.morning_start, cfg.morning_end),
        awake=_value(snapshot, cfg.awake) == "on",
        now_hour=local.hour,
        presence_known=presence_known,
    )


# --------------------------------------------------------------------------- doors

_UNLOCKED = {"unlocked", "unlocking", "open", "opening"}


def evaluate_doors(snapshot: Snapshot, cfg: HouseConfig, now: datetime | None = None) -> tuple[DoorStatus, ...]:
    """Merge each door's lock sources and contact sensors.

    ``locking`` counts as locked only for ``cfg.lock_motion_grace``; a lock stuck
    in ``locking`` longer than that is reported as ``pending`` (not secure).
    """
    out = []
    for door in cfg.doors:
        sources = tuple((label, eid, _value(snapshot, eid) or "unavailable") for eid, label in door.locks)
        known = [(eid, state) for _, eid, state in sources if not is_bad(state)]
        jammed = [eid for eid, state in known if state == "jammed"]
        unlocked = [eid for eid, state in known if state in _UNLOCKED]
        stuck = [
            eid
            for eid, state in known
            if state == "locking"
            and now is not None
            and (_since(snapshot, eid) is None or now - _since(snapshot, eid) > cfg.lock_motion_grace)  # type: ignore[operator]
        ]
        locked = [eid for eid, state in known if state == "locked" or (state == "locking" and eid not in stuck)]
        if jammed:
            lock, culprits = "jammed", jammed
        elif unlocked:
            lock, culprits = "unlocked", unlocked
        elif stuck:
            lock, culprits = "pending", stuck
        elif locked:
            lock, culprits = "locked", locked
        else:
            lock, culprits = "unknown", []
        disagree = bool(locked) and bool(unlocked)
        since_values = [_since(snapshot, eid) for eid in culprits]
        # The oldest culprit: a second source changing later must not reset the age.
        since = min((s for s in since_values if s), default=None)
        contact_states = [_value(snapshot, c) for c in door.contacts]
        known_contacts = [s for s in contact_states if not is_bad(s)]
        is_open: bool | None = any(s == "on" for s in known_contacts) if known_contacts else None
        out.append(DoorStatus(door.key, door.name, lock, is_open, disagree, sources, since))
    return tuple(out)


# --------------------------------------------------------------------------- security


def _who(ctx: HouseContext, cfg: HouseConfig) -> str:
    if not cfg.people:
        return "presence not set"
    if ctx.away:
        return "nobody home"
    if not ctx.people_home and not ctx.presence_known:
        return "presence unknown"
    if len(ctx.people_home) == len(cfg.people):
        return "everyone home"
    names = [p.name for p in cfg.people if p.entity_id in ctx.people_home]
    return f"{' and '.join(names)} home" if names else "presence unknown"


def evaluate_security(snapshot: Snapshot, ctx: HouseContext, cfg: HouseConfig) -> SecurityReport:
    """Compute the security verdict."""
    items: list[Item] = []
    raised = ctx.night or ctx.away

    safety_clear: bool | None = True
    for sensor in cfg.safety:
        value = _value(snapshot, sensor.entity_id)
        if is_bad(value):
            if safety_clear is True:
                safety_clear = None
            items.append(
                Item(
                    key=f"safety_unknown:{sensor.entity_id}",
                    severity=Severity.WARN,
                    icon="mdi:smoke-detector-variant-alert",
                    title=f"{sensor.name}: sensor offline",
                    detail="Not reporting, so it is not known to be clear",
                    since=_since(snapshot, sensor.entity_id),
                )
            )
        elif value == "on":
            safety_clear = False
            items.append(
                Item(
                    key=f"safety:{sensor.entity_id}",
                    severity=Severity.CRITICAL,
                    icon=sensor.icon or "mdi:alert",
                    title=f"{sensor.name} detected",
                    since=_since(snapshot, sensor.entity_id),
                )
            )
    if ctx.alarm == "triggered":
        items.append(
            Item(
                key="alarm:triggered",
                severity=Severity.CRITICAL,
                icon="mdi:alarm-light",
                title="Alarm triggered",
                since=_since(snapshot, cfg.alarm),
            )
        )

    garages_closed = 0
    for garage in cfg.garages:
        value = _value(snapshot, garage.entity_id)
        since = _since(snapshot, garage.entity_id)
        if value in ("open", "opening"):
            late_open = _age(ctx, since) >= cfg.garage_alert_after
            items.append(
                Item(
                    key=f"garage_open:{garage.entity_id}",
                    severity=Severity.ALERT if raised or late_open else Severity.WARN,
                    icon="mdi:garage-open-variant",
                    title=f"{garage.name} open",
                    detail="after dark" if ctx.night else "",
                    since=since,
                    action=Action("Close", "cover", "close_cover", (garage.entity_id,)),
                    sleep_handles=True,
                )
            )
        elif value == "closed":
            garages_closed += 1
        elif not is_bad(value):
            # closing (beyond the normal travel time) or any other non-closed state
            age = _age(ctx, since)
            if value == "closing" and age < cfg.garage_motion_grace:
                continue
            items.append(
                Item(
                    key=f"garage_stuck:{garage.entity_id}",
                    severity=Severity.ALERT if raised or age >= cfg.garage_alert_after else Severity.WARN,
                    icon="mdi:garage-alert-variant",
                    title=f"{garage.name} not closed",
                    detail=f"stuck {value}",
                    since=since,
                    action=Action("Close", "cover", "close_cover", (garage.entity_id,)),
                    sleep_handles=True,
                )
            )
        else:
            items.append(
                Item(
                    key=f"garage_unknown:{garage.entity_id}",
                    severity=Severity.WARN,
                    icon="mdi:garage-alert-variant",
                    title=f"{garage.name}: status unknown",
                    detail="Opener offline",
                    since=since,
                )
            )

    doors = evaluate_doors(snapshot, cfg, ctx.now)
    doors_locked = 0
    open_count = 0
    for door, dcfg in zip(doors, cfg.doors, strict=True):
        # Command one lock source (the first available, local sources are listed
        # first) rather than every integration fronting the same physical lock.
        available = [eid for eid, _ in dcfg.locks if not is_bad(_value(snapshot, eid))]
        lock_target = (available[0],) if available else tuple(eid for eid, _ in dcfg.locks[:1])
        if door.lock == "locked":
            doors_locked += 1
        elif door.lock in ("unlocked", "jammed", "pending"):
            jammed = door.lock == "jammed"
            pending = door.lock == "pending"
            detail = "lock sources disagree" if door.disagree else ("stuck locking" if pending else "")
            title = (
                f"{door.name} lock jammed"
                if jammed
                else f"{door.name} lock not confirmed"
                if pending
                else f"{door.name} unlocked"
            )
            items.append(
                Item(
                    key=f"door_unlocked:{door.key}",
                    severity=Severity.ALERT if raised or ctx.armed or jammed else Severity.WARN,
                    icon="mdi:lock-alert" if jammed or pending else "mdi:lock-open-variant",
                    title=title,
                    detail=detail,
                    since=door.since,
                    action=Action("Lock", "lock", "lock", lock_target),
                    sleep_handles=not jammed,
                )
            )
        else:
            items.append(
                Item(
                    key=f"door_lock_unknown:{door.key}",
                    severity=Severity.WARN,
                    icon="mdi:lock-question",
                    title=f"{door.name}: lock offline",
                    detail="Every lock source is unavailable",
                )
            )
        if door.open:
            open_count += 1
            contact_since = min(
                (s for s in (_since(snapshot, c) for c in dcfg.contacts if _value(snapshot, c) == "on") if s),
                default=None,
            )
            long_open = _age(ctx, contact_since) >= cfg.opening_alert_after
            items.append(
                Item(
                    key=f"door_open:{door.key}",
                    severity=Severity.ALERT if raised or long_open else Severity.WARN,
                    icon="mdi:door-open",
                    title=f"{door.name} is open",
                    since=contact_since,
                )
            )
        elif dcfg.contacts and door.open is None:
            items.append(
                Item(
                    key=f"door_contact_unknown:{door.key}",
                    severity=Severity.WARN,
                    icon="mdi:help-circle-outline",
                    title=f"{door.name}: door sensor offline",
                    detail="Shown as unknown, not closed",
                )
            )

    for opening in cfg.openings:
        value = _value(snapshot, opening.entity_id)
        since = _since(snapshot, opening.entity_id)
        if value == "on":
            open_count += 1
            long_open = _age(ctx, since) >= cfg.opening_alert_after
            items.append(
                Item(
                    key=f"opening:{opening.entity_id}",
                    severity=Severity.ALERT if raised or long_open else Severity.WARN,
                    icon="mdi:door-open",
                    title=f"{opening.name} open",
                    since=since,
                )
            )
        elif is_bad(value):
            items.append(
                Item(
                    key=f"opening_unknown:{opening.entity_id}",
                    severity=Severity.WARN,
                    icon="mdi:help-circle-outline",
                    title=f"{opening.name}: sensor offline",
                    detail="Shown as unknown, not closed",
                )
            )

    if ctx.away and ctx.alarm == "disarmed":
        items.append(
            Item(
                key="alarm:away_disarmed",
                severity=Severity.ALERT,
                icon="mdi:shield-off-outline",
                title="Nobody home and the alarm is off",
                action=Action("Arm away", "alarm_control_panel", "alarm_arm_away", (cfg.alarm,)),
            )
        )
    elif is_bad(ctx.alarm):
        items.append(
            Item(
                key="alarm:offline",
                severity=Severity.WARN,
                icon="mdi:shield-alert-outline",
                title="Alarm panel offline",
            )
        )

    issues = tuple(_sort_items(items))
    level = issues[0].severity.value if issues else LEVEL_OK
    if issues:
        count = len(issues)
        title = f"{_plural(count, 'thing')} need{'s' if count == 1 else ''} attention"
    else:
        title = "All secure"

    dog_value = _value(snapshot, cfg.dog_door)
    dog_door = (
        None
        if dog_value is None
        else {
            "state": "unknown" if is_bad(dog_value) else ("open" if dog_value == "on" else "closed"),
            "since": (_since(snapshot, cfg.dog_door) or ctx.now).isoformat(),
        }
    )
    stats = {
        "alarm": {"state": ctx.alarm, "label": alarm_label(ctx.alarm)},
        "doors": {"locked": doors_locked, "total": len(doors)},
        "garages": {"closed": garages_closed, "total": len(cfg.garages)},
        "openings": {"open": open_count, "total": len(cfg.openings) + len(doors)},
    }
    return SecurityReport(
        level=level,
        title=title,
        subtitle=f"{alarm_label(ctx.alarm)} · {_who(ctx, cfg)}",
        issues=issues,
        doors=doors,
        stats=stats,
        dog_door=dog_door,
        safety_clear=safety_clear,
    )


# --------------------------------------------------------------------------- attention


def critical_battery_entities(snapshot: Snapshot, cfg: HouseConfig) -> list[str]:
    """Battery sensors of security devices (locks, door sensors, keypads, smoke alarms)."""
    include = re.compile(cfg.critical_battery_pattern)
    exclude = re.compile(cfg.critical_battery_exclude)
    return sorted(
        eid
        for eid, st in snapshot.items()
        if eid.startswith("sensor.")
        and st.attributes.get("device_class") == "battery"
        and include.search(eid)
        and not exclude.search(eid)
    )


def _battery_name(entity_id: str, st: EntityState) -> str:
    name = str(st.attributes.get("friendly_name") or entity_id)
    name = re.sub(r"\s*battery$", "", name, flags=re.IGNORECASE).strip()
    return name or entity_id


def evaluate_attention(snapshot: Snapshot, ctx: HouseContext, cfg: HouseConfig) -> tuple[Item, ...]:
    """Household-actionable items that are not security issues."""
    items: list[Item] = []

    car_lock = _value(snapshot, cfg.car_lock)
    car_since = _since(snapshot, cfg.car_lock)
    if (
        car_lock == "unlocked"
        and _value(snapshot, cfg.car_tracker) == "home"
        and _age(ctx, car_since) >= cfg.car_unlocked_after
    ):
        detail = "Parked at home"
        if _value(snapshot, cfg.car_auto_lock_flag) == "off":
            detail += " · auto-lock is off"
        name = str(_state(snapshot, cfg.car_lock).attributes.get("friendly_name") or "Car")  # type: ignore[union-attr]
        items.append(
            Item(
                key=f"car_unlocked:{cfg.car_lock}",
                severity=Severity.WARN,
                icon="mdi:car-key",
                title=f"{name} is unlocked",
                detail=detail,
                since=car_since,
                action=Action("Lock", "lock", "lock", (cfg.car_lock,)),
                kind="attention",
            )
        )

    for eid in critical_battery_entities(snapshot, cfg):
        st = snapshot[eid]
        pct = _float(snapshot, eid)
        if pct is None or pct > cfg.battery_info_pct:
            continue
        severe = pct <= cfg.battery_warn_pct
        items.append(
            Item(
                key=f"battery:{eid}",
                severity=Severity.WARN if severe else Severity.INFO,
                icon="mdi:battery-alert-variant-outline" if severe else "mdi:battery-low",
                title=f"{_battery_name(eid, st)} battery {round(pct)}%",
                detail="May stop responding · replace now" if severe else "Replace soon",
                since=st.last_changed,
                kind="attention",
            )
        )

    for appliance in cfg.laundry:
        if _value(snapshot, appliance.entity_id) in cfg.laundry_done_states:
            items.append(
                Item(
                    key=f"laundry_done:{appliance.entity_id}",
                    severity=Severity.INFO,
                    icon=appliance.icon or "mdi:washing-machine",
                    title=f"{appliance.name} finished",
                    since=_since(snapshot, appliance.entity_id),
                    kind="attention",
                )
            )

    for vacuum in cfg.vacuums:
        st = _state(snapshot, vacuum.entity_id)
        if st and st.state == "error":
            detail = str(st.attributes.get("status") or st.attributes.get("error") or "")
            items.append(
                Item(
                    key=f"vacuum_error:{vacuum.entity_id}",
                    severity=Severity.WARN,
                    icon="mdi:robot-vacuum-alert",
                    title=f"{vacuum.name} is stuck",
                    detail=detail,
                    since=st.last_changed,
                    action=Action("Send home", "vacuum", "return_to_base", (vacuum.entity_id,)),
                    kind="attention",
                )
            )

    if _value(snapshot, cfg.shade_automation) == "off":
        items.append(
            Item(
                key="shades:automation_off",
                severity=Severity.INFO,
                icon="mdi:blinds-horizontal-closed",
                title="Shade automation is paused",
                detail="Glare, sunset and temperature rules are off",
                since=_since(snapshot, cfg.shade_automation),
                action=Action("Resume", "script", "enable_shade_automation"),
                kind="attention",
            )
        )
    if _value(snapshot, cfg.movie_mode) == "on":
        items.append(
            Item(
                key="shades:movie_mode",
                severity=Severity.INFO,
                icon="mdi:movie-open",
                title="Movie mode is on",
                detail="Living room shades held closed",
                since=_since(snapshot, cfg.movie_mode),
                action=Action("End", "script", "disable_movie_mode"),
                kind="attention",
            )
        )
    held = sorted(
        eid
        for eid, st in snapshot.items()
        if eid.startswith(cfg.shade_wrapper_prefix) and st.attributes.get("automation_override") is True
    )
    if held:
        items.append(
            Item(
                key="shades:manual_hold",
                severity=Severity.INFO,
                icon="mdi:hand-back-right-outline",
                title=f"{_plural(len(held), 'shade')} on manual hold",
                detail="Skipped by shade automations until resumed",
                action=Action("Resume all", "shade_dashboard", "clear_override", tuple(held)),
                kind="attention",
            )
        )

    if _value(snapshot, cfg.bed_priming) == "on":
        items.append(
            Item(
                key="bed:priming",
                severity=Severity.INFO,
                icon="mdi:water-alert-outline",
                title="Bed needs priming",
                since=_since(snapshot, cfg.bed_priming),
                kind="attention",
            )
        )
    return tuple(_sort_items(items))


# --------------------------------------------------------------------------- bedtime


def evaluate_bedtime(
    security: SecurityReport,
    attention: tuple[Item, ...],
    snapshot: Snapshot,
    ctx: HouseContext,
    sleep_lights: Iterable[str],
    light_floors: Mapping[str, str],
) -> BedtimeReport:
    """Split tonight's open items into "Needs you" and "Sleep will take care of"."""
    needs_you = [i for i in security.issues if not i.sleep_handles]
    needs_you += [i for i in attention if i.key.startswith("laundry_done:")]
    handles = [i for i in security.issues if i.sleep_handles]
    on = [eid for eid in sleep_lights if eid.startswith("light.") and _value(snapshot, eid) == "on"]
    by_floor: dict[str, int] = {}
    for eid in on:
        floor = light_floors.get(eid, "other")
        by_floor[floor] = by_floor.get(floor, 0) + 1
    return BedtimeReport(
        active=ctx.mode == "bedtime",
        needs_you=tuple(_sort_items(needs_you)),
        sleep_handles=tuple(_sort_items(handles)),
        lights_on=len(on),
        lights_on_by_floor=by_floor,
    )


def evaluate(
    snapshot: Snapshot,
    cfg: HouseConfig,
    now: datetime,
    tz: tzinfo,
    sleep_lights: Iterable[str] = (),
    light_floors: Mapping[str, str] | None = None,
) -> HouseReport:
    """Run every rule."""
    ctx = build_context(snapshot, cfg, now, tz)
    security = evaluate_security(snapshot, ctx, cfg)
    attention = evaluate_attention(snapshot, ctx, cfg)
    bedtime = evaluate_bedtime(security, attention, snapshot, ctx, list(sleep_lights), light_floors or {})
    return HouseReport(context=ctx, security=security, attention=attention, bedtime=bedtime)
