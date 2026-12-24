---
name: Message on/off switch
description: Every template-driven send must honour the Super Admin switch, and switching on never releases earlier work.
---
Each saved message (library email, order/event email, SMS, WABA, expiry digest) has a Super Admin on/off switch, per channel.

**Why:** the user requires that an off message sends nothing for its event, that nothing skipped or queued while off is sent later, and that no screen claims an email was sent. An explicit Send test email still works when off.

**How to apply:** a new send path must check the switch at send time and record a terminal outcome. Library rendering/readiness lookups stay independent of the switch, otherwise switching a required email off would make the app report unready. A toggle bumps the template version so earlier queued work is refused.
