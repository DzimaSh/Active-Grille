"""ID7 interface manifest, adapted from the MIT MGU App Kit (see kit/LICENSE)."""
import json
import os

# The cluster's shown time, for the car's time zone (kit/runtime/carclock.js).
CLOCK_IFACE, CLOCK_FIELD = 'de.bmw.infotainment.KombiIF', 'statusShowTimeDate'
# the controller for every app, for a head unit whose HMI has no controller gate (kit/runtime/display.js frontCcu)
CCU_IFACE, CCU_FIELD = 'de.bmw.infotainment.controlelements.FrontCCU', 'statusRotaryEncoderState'
# Platform proxies every OAP app needs (same set BMW's apps declare).
PLATFORM_PROXIES = {
    "de.bmw.infotainment.hmi.entrypoint.EntryPoint": "*",
    "de.bmw.infotainment.hmi.entrypoint.EntryPointManager": "*",
    "de.bmw.infotainment.hmi.remote.RemoteHmi": "*",
    "de.bmw.infotainment.hmi.remote.RemoteHmiApplication": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.ResourceBundle": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.ResourceManager": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.StringBundle": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseInstance": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseProvider": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseRegistry": {
        "attributes": {"useCaseIds": "r"}, "broadcasts": ["registryUpdate"], "instances": "*", "methods": ["getProvider"]},
    "de.bmw.infotainment.lifecycle.lifecycle.Lifecycle": {"attributes": {"powerStateDetailed": "rs"}, "instances": "Front"},
    "de.bmw.infotainment.personalization.SessionManager": "*",
    "de.bmw.infotainment.personalization.UserAccount": {
        "attributes": {"firstName": "rs", "gcid": "rs", "id": "r", "name": "rs", "type": "r"},
        "broadcasts": ["requestUpdateConnectedDriveCredentials"], "instances": "*"},
    "de.bmw.infotainment.dataprivacy.privacysettings.PrivacySettings": {
        "attributes": {"allSettings": "rs"}, "instances": "1",
        "methods": ["addOrUpdateSetting", "setDynamicAvailable", "setDynamicEnable"]},
    "de.bmw.infotainment.telematic.oap.AppBookmarks": {"instances": ["${userId}"], "methods": ["registerBookmark"]},
    "de.bmw.infotainment.telematic.oap.PrivateEntryPoint": {
        "instances": ["${userId}"], "methods": ["registerEntryPoint", "unregisterEntryPoint", "setSelected", "setAvailability"]},
    "de.bmw.infotainment.telematic.oap.WakeUpOnDemand": {"instances": ["${userId}"], "methods": ["registerParticipant", "unregisterParticipant"]},
    "de.bmw.infotainment.telematic.oap.WodControl": {"instances": "${userId}", "methods": ["offerService", "stopOfferingService"]},
    "de.bmw.infotainment.telematic.oapcontroller.OAPController": "*",
    "de.bmw.infotainment.telematic.provisioning.Provisioning": {
        "broadcasts": ["provisioningDataJSON"], "instances": "1", "methods": ["getValueJSON", "setFilterForProvisioningData"]},
    "de.bmw.infotainment.vehicle.Vehicle": {"attributes": {"statusNewCurrentUnitsStatusExt": "rs"}, "instances": "1"},
    "de.bmw.infrastructure.EnvironmentalInformation": {"attributes": {"UnitBN2020": "rs"}, "instances": "1"},
    "org.genivi.nodestatemanager.Consumer": {
        "broadcasts": ["ShutdownEvents", "SessionStateChanged"], "instances": "NSMConsumer",
        "methods": ["LifecycleRequestComplete", "RegisterShutdownClient", "UnRegisterShutdownClient"]},
}
PLATFORM_SERVICES = {
    "de.bmw.infotainment.telematic.oap.AppStatus": {"instances": ["${userId}"]},
    "de.bmw.infotainment.telematic.oap.TriggersControl": {"instances": ["${userId}"]},
}

def manifest_for(spec):
    proxies = dict(PLATFORM_PROXIES)
    for iface, fields in spec.get('signals', {}).items():
        inst = fields.get('_instances', '1') if isinstance(fields, dict) else '1'
        entry = {'instances': inst}
        if isinstance(fields, dict):
            attrs = {k: v for k, v in fields.items() if not k.startswith('_')}
            meths = fields.get('_methods')
            evts = fields.get('_broadcasts')
            if attrs: entry['attributes'] = attrs
            if meths: entry['methods'] = meths
            if evts: entry['broadcasts'] = evts
        else:
            entry = '*'
        proxies[iface] = entry
    # the car's time zone for every app (kit/runtime/carclock.js), beside the app's own KombiIF fields
    k = proxies.get(CLOCK_IFACE)
    if k is None:
        proxies[CLOCK_IFACE] = {'instances': '1', 'attributes': {CLOCK_FIELD: 'rs'}}
    elif isinstance(k, dict):
        k.setdefault('attributes', {}).setdefault(CLOCK_FIELD, 'rs')
    c = proxies.get(CCU_IFACE)
    if c is None:
        proxies[CCU_IFACE] = {'instances': '1', 'attributes': {CCU_FIELD: 'rs'}}
    elif isinstance(c, dict):
        c.setdefault('attributes', {}).setdefault(CCU_FIELD, 'rs')
    return {'proxies': proxies, 'services': PLATFORM_SERVICES}


# The interface catalog BMW's installer checks an app's SOME/IP manifest against (on iDrive 7). The Store builds our
# apps on the head unit itself, where it is; elsewhere (a PC build) there is none and nothing is taken out.
UNIT_CATALOG = os.environ.get('MGU_SOMEIP_CATALOG', '/etc/oap/someip/someip-interfaces.json')


def fit_to_unit(manifest, spec, catalog=None):
    """Takes out of manifest (in place) what this unit's interface catalog lacks, so BMW's installer accepts the app:
    BMW's generator refuses the whole app for one field, method, broadcast or instance its firmware's version of an
    interface doesn't have, or a field asked for with an access it lacks (issue #145: "Requested field
    'statusBattery2' not found in interface CDS", "Requested read for statusBattery2 but no getter available").
    Of any interface: missing fields, methods, broadcasts and instances go, and a field's r / s / w goes without
    its getter / notifier / setter (the field with none left). An interface the unit lacks altogether goes when
    app.json marks it "_optional" (any other is left for the Store, which drops it, or the installer, which says
    so). An interface left with nothing to use, or with no instance, goes too. Returns {what is missing: what the app loses}, for kit/missing-interfaces.json;
    {} without a catalog."""
    path = catalog or UNIT_CATALOG
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding='utf-8') as f:
            db = json.load(f)
        have, instance_ids = db.get('interfaces'), db.get('instanceIDs')
    except (OSError, ValueError, AttributeError):
        return {}
    if not isinstance(have, dict) or not have:
        return {}
    if not isinstance(instance_ids, dict):
        instance_ids = None
    signals = spec.get('signals', {})
    reason = {i: f.get('_optional') for i, f in signals.items() if isinstance(f, dict) and f.get('_optional')}
    proxies = manifest['proxies']
    missing = {}

    def names(x):
        if isinstance(x, dict):
            return set(x)
        return {e.get('name') for e in (x or []) if isinstance(e, dict)}

    for iface in list(signals):
        entry = proxies.get(iface)
        if entry is None:
            continue
        unit = have.get(iface)
        if not isinstance(unit, dict):
            if iface in reason:
                del proxies[iface]
                missing[iface] = reason[iface]
            continue
        if not isinstance(entry, dict):
            continue
        gone = []
        # instances by name ('*' and the app's own '${userId}' are not looked up)
        inst = entry.get('instances')
        if instance_ids is not None and inst not in (None, '*'):
            known_inst = instance_ids.get(iface)
            asked = inst if isinstance(inst, list) else [inst]
            lost = [n for n in asked if '${' not in str(n) and not (isinstance(known_inst, dict) and known_inst.get(str(n)))]
            if lost:
                gone += ['instance ' + str(n) for n in lost]
                keep = [n for n in asked if n not in lost]
                if not keep:
                    del proxies[iface]
                    missing[iface + ': ' + ', '.join(gone)] = reason.get(iface) or 'these signals'
                    continue
                entry['instances'] = keep if isinstance(inst, list) else keep[0]
        # a field's access: r needs its getter, s its notifier, w its setter
        attrs = entry.get('attributes')
        if isinstance(attrs, dict):
            fields = unit.get('fields') if isinstance(unit.get('fields'), dict) else {}
            for n, mode in list(attrs.items()):
                f = fields.get(n)
                if not isinstance(f, dict) or not isinstance(mode, str):
                    continue
                left = ''.join(c for c in mode if {'r': 'getter', 's': 'notifier', 'w': 'setter'}.get(c, '') in f or c not in 'rsw')
                if left != mode:
                    gone.append('%s (%s)' % (n, ''.join(c for c in mode if c not in left)))
                    if left:
                        attrs[n] = left
                    else:
                        del attrs[n]
            if not attrs:
                del entry['attributes']
        for key, part in (('attributes', 'fields'), ('methods', 'methods'), ('broadcasts', 'events')):
            asked = entry.get(key)
            if not asked:
                continue
            known = names(unit.get(part))
            lost = [n for n in asked if n not in known]
            if not lost:
                continue
            gone += lost
            if isinstance(asked, dict):
                entry[key] = {n: v for n, v in asked.items() if n in known}
            else:
                entry[key] = [n for n in asked if n in known]
            if not entry[key]:
                del entry[key]
        if gone:
            missing[iface + ': ' + ', '.join(gone)] = reason.get(iface) or 'these signals'
            if not any(entry.get(k) for k in ('attributes', 'methods', 'broadcasts')):
                del proxies[iface]
    return missing
