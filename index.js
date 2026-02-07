require('dotenv').config();
const express = require('express');
const Groq = require('groq-sdk');
const cors = require('cors');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;

const app = express();
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// In-memory user storage
const users = {};

// Passport configuration
passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "http://localhost:3000/auth/google/callback"
  },
  (accessToken, refreshToken, profile, done) => {
    // Store user in memory
    const user = {
      id: profile.id,
      email: profile.emails[0].value,
      name: profile.displayName,
      picture: profile.photos[0].value
    };
    users[profile.id] = user;
    return done(null, user);
  }
));

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser((id, done) => {
  done(null, users[id]);
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUnfinnitialize: false
}));
app.use(passport.initialize());
app.use(passport.session());

// Serve static files
app.use(express.static('public'));

// Auth routes
app.get('/auth/google',
  passport.authenticate('google', { scope: ['profile', 'email'] })
);

app.get('/auth/google/callback',
  passport.authenticate('google', { failureRedirect: '/' }),
  (req, res) => {
    res.redirect('/dashboard.html');
  }
);

app.get('/auth/logout', (req, res) => {
  req.logout((err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.redirect('/');
  });
});

app.get('/auth/user', (req, res) => {
  if (req.isAuthenticated()) {
    res.json({ authenticated: true, user: req.user });
  } else {
    res.json({ authenticated: false });
  }
});

// Protected route - Check auth
function isAuthenticated(req, res, next) {
  if (req.isAuthenticated()) {
    return next();
  }
  res.status(401).json({ error: 'Not authenticated' });
}

// Generate plan endpoint (protected)
app.post('/generate-plan', isAuthenticated, async (req, res) => {
  try {
    const { degree, subjects, careerGoal, hoursPerDay } = req.body;

    const prompt = `Create a weekly study plan for a student with:
- Degree: ${degree}
- Subjects: ${subjects}
- Career Goal: ${careerGoal}
- Available Hours per Day: ${hoursPerDay}

Generate:
1. A weekly study schedule (Monday-Sunday) with specific time blocks for each subject
2. A skill roadmap with 5 key skills they need to develop for their career goal, with actionable steps

Format the response as JSON with this structure:
{
  "weeklySchedule": [
    {"day": "Monday", "tasks": [{"subject": "Math", "hours": 2, "focus": "Calculus practice"}]},
    ...
  ],
  "skillRoadmap": [
    {"skill": "Programming", "priority": "High", "steps": ["Learn Python basics", "Build 3 projects"]},
    ...
  ]
}

Return ONLY valid JSON, no other text.`;

    const completion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: "You are a study planning assistant. Always respond with valid JSON only, no additional text."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0.7,
      max_tokens: 2000
    });

    const responseText = completion.choices[0].message.content.trim();
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    const planData = JSON.parse(jsonMatch ? jsonMatch[0] : responseText);

    res.json({
      success: true,
      data: planData
    });

  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:3000`);
});