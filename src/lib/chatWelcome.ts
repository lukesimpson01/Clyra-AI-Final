export type WelcomeDaypart = "morning" | "midday" | "afternoon" | "night" | "lateNight";
export type WelcomeGreeting = { before: string; highlight: string; after: string };
export export interface WelcomeActivity {
  title: string;
  summary: string;
  when: string;
  status: "complete" | "running" | "failed";
}

export const WELCOME_GREETINGS: Record<WelcomeDaypart, WelcomeGreeting[]> = {
  morning: [
    { before: "Good ", highlight: "morning", after: ", " },
    { before: "A fresh ", highlight: "start", after: ", " },
    { before: "Ready for a ", highlight: "bright start", after: ", " },
    { before: "Let's build some ", highlight: "momentum", after: ", " },
    { before: "Your next ", highlight: "big idea", after: ", " },
    { before: "A little ", highlight: "morning focus", after: ", " },
    { before: "Time to make something ", highlight: "useful", after: ", " },
    { before: "Let's make this ", highlight: "morning count", after: ", " },
    { before: "Start with one ", highlight: "good move", after: ", " },
    { before: "A new day, a new ", highlight: "possibility", after: ", " },
    { before: "Ready to get ", highlight: "in motion", after: ", " },
    { before: "Let's turn that idea into ", highlight: "progress", after: ", " },
    { before: "Your day, your ", highlight: "direction", after: ", " },
    { before: "Fresh coffee, fresh ", highlight: "thinking", after: ", " },
    { before: "Let's find your ", highlight: "first win", after: ", " },
    { before: "Make room for ", highlight: "something great", after: ", " },
    { before: "Let's get the ", highlight: "important stuff", after: ", " },
    { before: "A calm start, ", highlight: "clear focus", after: ", " },
    { before: "What's worth ", highlight: "building today", after: ", " },
    { before: "Let's make progress feel ", highlight: "easy", after: ", " },
  ],
  midday: [
    { before: "Good ", highlight: "midday", after: ", " },
    { before: "How's the ", highlight: "day going", after: ", " },
    { before: "Ready for a ", highlight: "midday reset", after: ", " },
    { before: "Let's keep the ", highlight: "momentum", after: ", " },
    { before: "Time for the next ", highlight: "important thing", after: ", " },
    { before: "A quick pause, then ", highlight: "progress", after: ", " },
    { before: "What's the next ", highlight: "best move", after: ", " },
    { before: "Let's make the rest of today ", highlight: "count", after: ", " },
    { before: "Still plenty of time for ", highlight: "good work", after: ", " },
    { before: "Ready to clear the ", highlight: "next hurdle", after: ", " },
    { before: "Let's get one more ", highlight: "win", after: ", " },
    { before: "Keep the day ", highlight: "moving forward", after: ", " },
    { before: "Let's turn the plan into ", highlight: "action", after: ", " },
    { before: "A fresh look at the ", highlight: "priorities", after: ", " },
    { before: "What would make today feel ", highlight: "productive", after: ", " },
    { before: "Let's sort the ", highlight: "busy bits", after: ", " },
    { before: "A little clarity goes a ", highlight: "long way", after: ", " },
    { before: "Ready to make the next step ", highlight: "simple", after: ", " },
    { before: "Let's pick up the ", highlight: "pace", after: ", " },
    { before: "Your next idea deserves ", highlight: "attention", after: ", " },
  ],
  afternoon: [
    { before: "Good ", highlight: "afternoon", after: ", " },
    { before: "Let's make this ", highlight: "afternoon count", after: ", " },
    { before: "Ready for a little ", highlight: "momentum", after: ", " },
    { before: "Let's get the ", highlight: "next thing", after: ", " },
    { before: "Time to turn effort into ", highlight: "results", after: ", " },
    { before: "One more ", highlight: "good step", after: ", " },
    { before: "Let's clear some ", highlight: "headspace", after: ", " },
    { before: "A good time to ", highlight: "make progress", after: ", " },
    { before: "What's still on the ", highlight: "wish list", after: ", " },
    { before: "Let's finish something ", highlight: "meaningful", after: ", " },
    { before: "Keep your focus on the ", highlight: "outcome", after: ", " },
    { before: "Let's make the hard part ", highlight: "easier", after: ", " },
    { before: "Ready to move an idea ", highlight: "forward", after: ", " },
    { before: "Let's get a little more ", highlight: "done", after: ", " },
    { before: "A clear next step changes ", highlight: "everything", after: ", " },
    { before: "Let's give the best idea ", highlight: "some attention", after: ", " },
    { before: "Time for a ", highlight: "smart shortcut", after: ", " },
    { before: "Let's turn loose ends into ", highlight: "finished work", after: ", " },
    { before: "A steady pace, a ", highlight: "strong finish", after: ", " },
    { before: "What's your next ", highlight: "small win", after: ", " },
  ],
  night: [
    { before: "Good ", highlight: "evening", after: ", " },
    { before: "Let's wrap the day with ", highlight: "something good", after: ", " },
    { before: "Ready for a quieter ", highlight: "focus", after: ", " },
    { before: "A little evening ", highlight: "inspiration", after: ", " },
    { before: "Let's make space for ", highlight: "what matters", after: ", " },
    { before: "Time to bring an idea ", highlight: "together", after: ", " },
    { before: "What's one thing worth ", highlight: "finishing", after: ", " },
    { before: "Let's keep it ", highlight: "simple tonight", after: ", " },
    { before: "A calm moment for ", highlight: "clear thinking", after: ", " },
    { before: "Let's close a few ", highlight: "open loops", after: ", " },
    { before: "Your next idea can start ", highlight: "right here", after: ", " },
    { before: "Ready to make a little ", highlight: "progress", after: ", " },
    { before: "Let's turn the noise down and ", highlight: "focus", after: ", " },
    { before: "A good evening for ", highlight: "good ideas", after: ", " },
    { before: "Let's get tomorrow one step ", highlight: "ahead", after: ", " },
    { before: "Small steps still ", highlight: "move things", after: ", " },
    { before: "What would make tonight ", highlight: "worthwhile", after: ", " },
    { before: "A thoughtful finish to the ", highlight: "day", after: ", " },
    { before: "Let's make this a ", highlight: "good use of time", after: ", " },
    { before: "Whenever you're ready, ", highlight: "I'm here", after: ", " },
  ],
  lateNight: [
    { before: "Still going? Let's keep it ", highlight: "clear", after: ", " },
    { before: "A quiet hour for ", highlight: "big ideas", after: ", " },
    { before: "Late-night ", highlight: "focus", after: ", " },
    { before: "Let's keep tonight ", highlight: "light and useful", after: ", " },
    { before: "One calm step at a ", highlight: "time", after: ", " },
    { before: "A little room for ", highlight: "curiosity", after: ", " },
    { before: "Let's untangle that ", highlight: "idea", after: ", " },
    { before: "Quiet hours, ", highlight: "clear thinking", after: ", " },
    { before: "Ready to sketch out a ", highlight: "plan", after: ", " },
    { before: "Let's make the next move ", highlight: "simple", after: ", " },
    { before: "A good time to ", highlight: "think things through", after: ", " },
    { before: "Still room for one ", highlight: "small win", after: ", " },
    { before: "Let's turn the late-night spark into ", highlight: "something real", after: ", " },
    { before: "No rush. Just ", highlight: "steady progress", after: ", " },
    { before: "A quiet space to ", highlight: "create", after: ", " },
    { before: "Let's leave the busy bits ", highlight: "behind", after: ", " },
    { before: "One last idea to ", highlight: "explore", after: ", " },
    { before: "Let's make tomorrow a little ", highlight: "easier", after: ", " },
    { before: "A moment for ", highlight: "what's next", after: ", " },
    { before: "Whenever you're ready for a ", highlight: "fresh thought", after: ", " },
  ],
};

export function welcomeDaypart(hour: number): WelcomeDaypart {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 14) return "midday";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "night";
  return "lateNight";
}

export function chooseWelcomeGreeting(previousKey?: string, hour = new Date().getHours(), random: () => number = Math.random): { greeting: WelcomeGreeting; key: string } {
  const part = welcomeDaypart(hour);
  const options = WELCOME_GREETINGS[part];
  const candidates = options.map((greeting, index) => ({ greeting, key: part + "-" + index }))
    .filter((candidate) => candidate.key !== previousKey);
  return candidates[Math.floor(random() * candidates.length)] ?? { greeting: options[0]!, key: part + "-0" };
}
