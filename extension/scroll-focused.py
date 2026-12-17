#!/usr/bin/python3
"""Reveal a focused editable object in Chromium using system accessibility.
No text retrieval, input synthesis, or network operation.
"""
import sys
import signal
import time
import gi
gi.require_version('Atspi', '2.0')
from gi.repository import Atspi

# Fail closed if accessibility calls stall.
signal.signal(signal.SIGALRM, signal.SIG_DFL)
signal.alarm(4)
Atspi.set_timeout(250, 500)
deadline = time.monotonic() + 2.5
pid = int(sys.argv[1])

def is_editable_focus(obj):
    states = obj.get_state_set()
    return (states.contains(Atspi.StateType.FOCUSED)
            and states.contains(Atspi.StateType.EDITABLE)
            and not states.contains(Atspi.StateType.DEFUNCT))

def find_focus(root):
    try:
        collection = root.get_collection_iface()
        if collection:
            states = Atspi.StateSet.new([Atspi.StateType.FOCUSED, Atspi.StateType.EDITABLE])
            all_ = Atspi.CollectionMatchType.ALL
            rule = Atspi.MatchRule.new(states, all_, {}, all_, [], all_, [], all_, False)
            for obj in collection.get_matches(rule, Atspi.CollectionSortOrder.CANONICAL, 8, True):
                if is_editable_focus(obj):
                    return obj
    except Exception:
        pass
    # Bounded traversal for providers without Collection support.
    stack = [root]
    visited = 0
    while stack and time.monotonic() < deadline and visited < 300:
        obj = stack.pop()
        visited += 1
        try:
            if is_editable_focus(obj):
                return obj
            count = min(obj.get_child_count(), 100)
            for i in range(count - 1, -1, -1):
                if time.monotonic() >= deadline:
                    break
                child = obj.get_child_at_index(i)
                if child is not None:
                    stack.append(child)
        except Exception:
            continue
    return None

def main():
    Atspi.init()
    desktop = Atspi.get_desktop(0)
    if not desktop:
        return 'no-accessibility-desktop'
    for i in range(min(desktop.get_child_count(), 100)):
        if time.monotonic() >= deadline:
            break
        try:
            app = desktop.get_child_at_index(i)
            if app is None or app.get_process_id() != pid:
                continue
            focus = find_focus(app)
            if focus is None:
                return 'no-focused-editable'
            if not is_editable_focus(focus):
                return 'focus-changed'
            component = focus.get_component_iface()
            if not component:
                return 'no-component'
            return 'scrolled' if component.scroll_to(Atspi.ScrollType.ANYWHERE) else 'scroll-not-supported'
        except Exception:
            continue
    return 'chromium-accessibility-not-found'

try:
    print(main())
except Exception:
    print('accessibility-error')
