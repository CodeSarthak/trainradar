# Wake-up alarm

Open a train, such as [22691](https://trainradar.co.in/?train=22691), and tap the alarm clock at the top of its panel. Choose the stop where you get off, check the arrival date and tap **Turn on**. The alarm rings near the second stop before yours.

<img src="screenshots/alarm-phone.png" alt="Setting an alarm for Secunderabad on a phone. It rings at 03:08 near Yadgir, two stops before." width="320">

**A website can’t set your phone’s own alarm.** This one rings only while the page is running.

- Keep the page open with the screen on. Plug in the phone and turn up the media volume. Use **Test sound** first.
- Locking the phone, switching apps, a call or other audio can stop it. If the page can tell, it shows **Alarm paused** until you resume it. It cannot tell you once the browser has closed.
- Set a backup in your phone’s clock app for the time shown.

![An active alarm on a desktop map](screenshots/alarm-desktop.png)

## When it rings

Two stops can be four minutes or four hours apart, so check the time as well. Skipped stops do not count. If only one stop is left before yours, the alarm uses that one and says so.

- The alarm takes the earlier of the timetable and the usual running time at that stop, then rings five minutes before it.
- If a report shows the train running ahead, the alarm moves earlier. A late report can move it back, but never past the soonest the train could reach your stop at its top speed. Expect to wake early on a late train.
- The page asks for one new report two minutes before ringing. If the alarm moves back by ten minutes or more, it asks again before the new time. With no signal it rings as planned. There is no regular polling.
- The alarm stays on for a run reported cancelled, and warns you to check [NTES](https://enquiry.indianrail.gov.in/mntes/). A train retimed since our [timetable snapshot](accuracy.md) can arrive before its alarm.

After a reload the alarm is still there. Most browsers need a tap before they allow the sound again. If the page slept past the time, it rings when it wakes and tells you how late it is. If the page stalls while its sound is still playing, the bell can ring early. An alarm nobody stops ends three hours after your expected arrival.

Your stop stays in this browser. A report check sends the train number and its starting date, the same as opening the train.

## Why it works this way

| Option | Why we don’t rely on it |
| --- | --- |
| Open the phone’s alarm app | Chrome opens only activities marked [BROWSABLE](https://developer.chrome.com/docs/android/intents#considerations). Android’s [example for setting an alarm](https://developer.android.com/guide/components/intents-common#CreateAlarm) is not marked that way. On an iPhone, a page can [run a shortcut](https://support.apple.com/guide/shortcuts/run-a-shortcut-from-a-url-apd624386f42/ios), but the passenger would have to build it first. |
| Calendar file | Google Calendar can [drop the alerts](https://support.google.com/calendar/thread/46877460) from an imported file, with no warning. |
| Scheduled notification | Chrome [stopped work](https://issues.chromium.org/40596304) on its API. Web Push needs a server. |
| A timer on a locked phone | Chrome for Android [freezes](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/platform/scheduler/main_thread/page_scheduler_impl.cc) a silent page after about a minute in the background. |

So the alarm holds a [screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API) and plays one quiet track from the moment you turn it on. That gives it a chance if the screen does lock, because browsers treat a page with sound differently and iPhone Safari has had [trouble starting new audio](https://bugs.webkit.org/show_bug.cgi?id=261554) while locked. Phones differ, so keep the screen on.

[Implementation notes](architecture.md)
