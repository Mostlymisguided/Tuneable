const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { issueAuthSession, revokeAllAuthSessions } = require('../utils/authSessions');
const { check, body, validationResult } = require('express-validator');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const spotifyService = require('../services/spotifyService');

// Country name to country code mapping
const countryCodeMap = {
  'United Kingdom': 'GB',
  'Afghanistan': 'AF',
  'Albania': 'AL',
  'Algeria': 'DZ',
  'Andorra': 'AD',
  'Angola': 'AO',
  'Antigua and Barbuda': 'AG',
  'Argentina': 'AR',
  'Armenia': 'AM',
  'Australia': 'AU',
  'Austria': 'AT',
  'Azerbaijan': 'AZ',
  'Bahamas': 'BS',
  'Bahrain': 'BH',
  'Bangladesh': 'BD',
  'Barbados': 'BB',
  'Belarus': 'BY',
  'Belgium': 'BE',
  'Belize': 'BZ',
  'Benin': 'BJ',
  'Bhutan': 'BT',
  'Bolivia': 'BO',
  'Bosnia and Herzegovina': 'BA',
  'Botswana': 'BW',
  'Brazil': 'BR',
  'Brunei': 'BN',
  'Bulgaria': 'BG',
  'Burkina Faso': 'BF',
  'Burundi': 'BI',
  'Cambodia': 'KH',
  'Cameroon': 'CM',
  'Canada': 'CA',
  'Cape Verde': 'CV',
  'Central African Republic': 'CF',
  'Chad': 'TD',
  'Chile': 'CL',
  'China': 'CN',
  'Colombia': 'CO',
  'Comoros': 'KM',
  'Congo': 'CG',
  'Costa Rica': 'CR',
  'Croatia': 'HR',
  'Cuba': 'CU',
  'Cyprus': 'CY',
  'Czech Republic': 'CZ',
  'Democratic Republic of the Congo': 'CD',
  'Denmark': 'DK',
  'Djibouti': 'DJ',
  'Dominica': 'DM',
  'Dominican Republic': 'DO',
  'East Timor': 'TL',
  'Ecuador': 'EC',
  'Egypt': 'EG',
  'El Salvador': 'SV',
  'England': 'GB-ENG',
  'Equatorial Guinea': 'GQ',
  'Eritrea': 'ER',
  'Estonia': 'EE',
  'Ethiopia': 'ET',
  'Fiji': 'FJ',
  'Finland': 'FI',
  'France': 'FR',
  'Gabon': 'GA',
  'Gambia': 'GM',
  'Georgia': 'GE',
  'Germany': 'DE',
  'Ghana': 'GH',
  'Greece': 'GR',
  'Grenada': 'GD',
  'Guatemala': 'GT',
  'Guinea': 'GN',
  'Guinea-Bissau': 'GW',
  'Guyana': 'GY',
  'Haiti': 'HT',
  'Honduras': 'HN',
  'Hungary': 'HU',
  'Iceland': 'IS',
  'India': 'IN',
  'Indonesia': 'ID',
  'Iran': 'IR',
  'Iraq': 'IQ',
  'Ireland': 'IE',
  'Israel': 'IL',
  'Italy': 'IT',
  'Ivory Coast': 'CI',
  'Jamaica': 'JM',
  'Japan': 'JP',
  'Jordan': 'JO',
  'Kazakhstan': 'KZ',
  'Kenya': 'KE',
  'Kiribati': 'KI',
  'Kosovo': 'XK',
  'Kuwait': 'KW',
  'Kyrgyzstan': 'KG',
  'Laos': 'LA',
  'Latvia': 'LV',
  'Lebanon': 'LB',
  'Lesotho': 'LS',
  'Liberia': 'LR',
  'Libya': 'LY',
  'Liechtenstein': 'LI',
  'Lithuania': 'LT',
  'Luxembourg': 'LU',
  'Macau': 'MO',
  'Madagascar': 'MG',
  'Malawi': 'MW',
  'Malaysia': 'MY',
  'Maldives': 'MV',
  'Mali': 'ML',
  'Malta': 'MT',
  'Marshall Islands': 'MH',
  'Mauritania': 'MR',
  'Mauritius': 'MU',
  'Mexico': 'MX',
  'Micronesia': 'FM',
  'Moldova': 'MD',
  'Monaco': 'MC',
  'Mongolia': 'MN',
  'Montenegro': 'ME',
  'Morocco': 'MA',
  'Mozambique': 'MZ',
  'Myanmar': 'MM',
  'Namibia': 'NA',
  'Nauru': 'NR',
  'Nepal': 'NP',
  'Netherlands': 'NL',
  'New Zealand': 'NZ',
  'Nicaragua': 'NI',
  'Niger': 'NE',
  'Nigeria': 'NG',
  'North Korea': 'KP',
  'North Macedonia': 'MK',
  'Norway': 'NO',
  'Oman': 'OM',
  'Pakistan': 'PK',
  'Palau': 'PW',
  'Palestine': 'PS',
  'Panama': 'PA',
  'Papua New Guinea': 'PG',
  'Paraguay': 'PY',
  'Peru': 'PE',
  'Philippines': 'PH',
  'Poland': 'PL',
  'Portugal': 'PT',
  'Qatar': 'QA',
  'Republic of the Congo': 'CG',
  'Romania': 'RO',
  'Russia': 'RU',
  'Rwanda': 'RW',
  'Saint Kitts and Nevis': 'KN',
  'Saint Lucia': 'LC',
  'Saint Vincent and the Grenadines': 'VC',
  'Samoa': 'WS',
  'San Marino': 'SM',
  'Sao Tome and Principe': 'ST',
  'Saudi Arabia': 'SA',
  'Scotland': 'GB-SCT',
  'Senegal': 'SN',
  'Serbia': 'RS',
  'Seychelles': 'SC',
  'Sierra Leone': 'SL',
  'Singapore': 'SG',
  'Slovakia': 'SK',
  'Slovenia': 'SI',
  'Solomon Islands': 'SB',
  'Somalia': 'SO',
  'South Africa': 'ZA',
  'South Korea': 'KR',
  'South Sudan': 'SS',
  'Spain': 'ES',
  'Sri Lanka': 'LK',
  'Sudan': 'SD',
  'Suriname': 'SR',
  'Swaziland': 'SZ',
  'Sweden': 'SE',
  'Switzerland': 'CH',
  'Syria': 'SY',
  'Taiwan': 'TW',
  'Tajikistan': 'TJ',
  'Tanzania': 'TZ',
  'Thailand': 'TH',
  'Togo': 'TG',
  'Tonga': 'TO',
  'Trinidad and Tobago': 'TT',
  'Tunisia': 'TN',
  'Turkey': 'TR',
  'Turkmenistan': 'TM',
  'Tuvalu': 'TV',
  'Uganda': 'UG',
  'Ukraine': 'UA',
  'United Arab Emirates': 'AE',
  'United States': 'US',
  'Uruguay': 'UY',
  'Uzbekistan': 'UZ',
  'Vanuatu': 'VU',
  'Vatican City': 'VA',
  'Venezuela': 'VE',
  'Vietnam': 'VN',
  'Wales': 'GB-WLS',
  'Yemen': 'YE',
  'Zambia': 'ZM',
  'Zimbabwe': 'ZW',
  'Other': 'XX'
}; // Added geoip-lite
const User = require('../models/User');
const InviteRequest = require('../models/InviteRequest');
const SpotifyImportRequest = require('../models/SpotifyImportRequest');
const Media = require('../models/Media');
const ListeningHistory = require('../models/ListeningHistory');
const {
  ListeningHistoryError,
  formatMediaArtist,
  resolveMediaByIdentifier,
  trackListeningSession,
} = require('../services/listeningHistoryService');
const { getSupportPerPlayReport } = require('../services/supportPerPlay');
const { getSolvencyReport, evaluatePlayAccess } = require('../services/solvencyService');
const authMiddleware = require('../middleware/authMiddleware');
const optionalAuthMiddleware = require('../middleware/optionalAuthMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const userPurgeService = require('../services/userPurgeService');
// const { transformResponse } = require('../utils/uuidTransform'); // Removed - using ObjectIds directly
// const { resolveId } = require('../utils/idResolver'); // Removed - using ObjectIds directly
const { sendUserRegistrationNotification, sendEmailVerification, sendPasswordChangedNotification } = require('../utils/emailService');
const rateLimit = require('../middleware/rateLimit');
const { checkNewPassword } = require('../utils/passwordPolicy');
const { isTokenRevoked } = require('../utils/sessionRevocation');
const { getBlockState, getBlockedUserIds, isBlockedBetween } = require('../utils/userBlocks');
const { createProfilePictureUpload, processAndUploadImage, getPublicUrl } = require('../utils/r2Upload');
const { resolveInviteForSignup, applyInviteUsage, inviteAttributionForSignup } = require('../utils/inviteSignup');
const { enrichMediaWithPlayability, playabilityOptionsFromRequest } = require('../utils/mediaPlayability');
const {
  resolveCreatorDisplay,
  PROFILE_CREDIT_ROLES,
  belongsOnCreatorLibrary,
} = require('../utils/creatorHelpers');
const {
  displayedProfileTuneBytes,
  sumTuneBytesGeneratedByOwnedMedia,
  sumConfirmedTuneBytesByMediaId,
  tuneBytesFor,
  libraryTuneByteFields,
} = require('../utils/mediaTuneBytes');

const router = express.Router();
const SECRET_KEY = require('../config/jwtSecret').getJwtSecret();

const loginThrottle = require('../utils/loginThrottle');

let dummyPasswordHashPromise = null;
function getDummyPasswordHash() {
  dummyPasswordHashPromise ||= bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
  return dummyPasswordHashPromise;
}

// Generous because whole venues can share one Wi-Fi IP; per-account lockout still applies.
const loginIpLimit = rateLimit({ name: 'login-ip', windowMs: 15 * 60 * 1000, max: 30 });
const changePasswordLimit = rateLimit({ name: 'change-password', windowMs: 15 * 60 * 1000, max: 10 });

// Configure upload using R2 or local fallback
const upload = createProfilePictureUpload();

const rekordboxMp3Upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (ext === '.mp3' || mime === 'audio/mpeg' || mime === 'audio/mp3') {
      return cb(null, true);
    }
    return cb(new Error('Only MP3 files are allowed'));
  },
});

const rekordboxXmlUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (
      ext === '.xml'
      || mime === 'text/xml'
      || mime === 'application/xml'
      || mime === 'application/octet-stream'
    ) {
      return cb(null, true);
    }
    return cb(new Error('Only XML library export files are allowed'));
  },
});
    
// Generate unique personal invite code
const deriveCodeFromUserId = (userId) => {
  return crypto.createHash('md5').update(userId.toString()).digest('hex').substring(0, 5).toUpperCase();
};

// @route   GET /api/users/validate-invite/:code
// @desc    Validate an invite code
// @access  Public
router.get('/validate-invite/:code', async (req, res) => {
  try {
    const { code } = req.params;
    
    if (!code || code.length !== 5) {
      return res.json({ valid: false });
    }
    
    // Use new helper method that checks both old and new structure
    const inviter = await User.findByInviteCode(code);
    
    if (inviter) {
      return res.json({ 
        valid: true, 
        inviterUsername: inviter.username 
      });
    } else {
      return res.json({ valid: false });
    }
  } catch (error) {
    console.error('Error validating invite code:', error);
    res.json({ valid: false });
  }
});

// Detect user location from IP address
router.get('/detect-location', async (req, res) => {
  try {
    // Extract IP address for geolocation
    const ip = req.headers['x-forwarded-for'] || req.connection.remoteAddress || req.ip;
    console.log(`Location detection IP: ${ip}`);
    
    // Get geolocation data from IPinfo Lite
    let geoData = null;
    try {
      const response = await axios.get(`https://api.ipinfo.io/lite/${ip}`, {
        timeout: 5000
      });
      geoData = response.data;
      console.log(`IPinfo Lite response: ${JSON.stringify(geoData)}`);
    } catch (error) {
      console.log(`IPinfo Lite error: ${error.message}`);
    }
    
    // Return location data for frontend
    if (geoData && geoData.country) {
      res.json({
        success: true,
        location: {
          city: null, // IPinfo Lite doesn't provide city
          region: null, // IPinfo Lite doesn't provide region
          country: geoData.country,
          countryCode: geoData.country_code
        }
      });
    } else {
      res.json({
        success: false,
        message: 'Could not detect location from IP address'
      });
    }
  } catch (error) {
    console.error('Location detection error:', error);
    res.status(500).json({ error: 'Failed to detect location' });
  }
});

// Register a new user with profile picture upload
router.post(
  '/register',
  upload.single('profilePic'),
  processAndUploadImage,
  [
    check('username').notEmpty().withMessage('Username is required'),
    check('email').isEmail().withMessage('Valid email is required'),
    check('password').isString().withMessage('Password is required'),
    // check('inviteCode')
    //   .isLength(4)
    //   .withMessage('Invite Code must be 4 characters long'),
  ],
  async (req, res) => {
    console.log('Incoming registration request:', { username: req.body?.username, email: req.body?.email });

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.error('Validation errors:', errors.array());
      return res.status(400).json({ errors: errors.array() });
    }
    try {
      const { username, email, password, cellPhone, givenName, familyName, homeLocation, locations, parentInviteCode } = req.body;

      const passwordProblem = await checkNewPassword(password, { username, email }, req.body.acceptPasswordWarnings);
      if (passwordProblem) {
        return res.status(passwordProblem.status).json(passwordProblem.body);
      }

      // Invite is optional — if provided it must be valid (attribution / credits)
      const invite = await resolveInviteForSignup(parentInviteCode);
      if (!invite.ok) {
        return res.status(400).json({ error: invite.error });
      }
      const inviter = invite.inviter;
      const inviteCodeObj = invite.inviteCodeObj;
      const isInviterAdmin = invite.isInviterAdmin;
      const resolvedParentCode = invite.code;
      
      // Determine primary location from form data
      const defaultLocation = { 
        city: null, 
        region: null, 
        country: null, 
        countryCode: null 
      };
      
      let homeLocationData;
      
      // Support legacy locations.primary/secondary for backward compatibility, but prefer homeLocation/secondaryLocation
      const locationData = homeLocation || locations?.primary;
      
      if (locationData && Object.keys(locationData).length > 0 && 
          (locationData.city || locationData.country || locationData.placeId)) {
        const { applyResolvedLocation } = require('../utils/locationUtils');
        homeLocationData = applyResolvedLocation({
          ...locationData,
          detectedFromIP: false,
        });
        console.log('Using user-provided location:', homeLocationData);
      } else {
        // No location provided - use null values
        homeLocationData = {
          ...defaultLocation,
          detectedFromIP: false
        };
        console.log('No location provided by user:', homeLocationData);
      }
      
      // Handle secondary location
      let secondaryLocationData = null;
      if (locations?.secondary && Object.keys(locations.secondary).length > 0 &&
          (locations.secondary.city || locations.secondary.country || locations.secondary.placeId)) {
        const { applyResolvedLocation } = require('../utils/locationUtils');
        secondaryLocationData = applyResolvedLocation(locations.secondary);
      }
      
      // Case-insensitive check for existing email or username
      // Escape special regex characters to prevent regex injection
      const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const existingUser = await User.findOne({ 
        $or: [
          { email: { $regex: new RegExp(`^${escapeRegex(email)}$`, 'i') } },
          { username: { $regex: new RegExp(`^${escapeRegex(username)}$`, 'i') } }
        ] 
      });
      if (existingUser) {
        console.error('Email or username already in use:', { email, username });
        // Return field-specific error (case-insensitive comparison)
        if (existingUser.email && existingUser.email.toLowerCase() === email.toLowerCase()) {
          return res.status(400).json({ 
            error: 'Email already in use',
            field: 'email' 
          });
        }
        if (existingUser.username && existingUser.username.toLowerCase() === username.toLowerCase()) {
          return res.status(400).json({ 
            error: 'Username already in use',
            field: 'username' 
          });
        }
        // Fallback for edge cases
        return res.status(400).json({ error: 'Email or username already in use' });
      }
      
      // Generate unique personal invite code
      const userId = new mongoose.Types.ObjectId();
      const personalInviteCode = deriveCodeFromUserId(userId);
      
      // Find the invite code object ID for tracking
      let parentInviteCodeId = null;
      if (inviteCodeObj && inviteCodeObj._id) {
        parentInviteCodeId = inviteCodeObj._id;
      }
      
      // Default string fields to empty string if falsy
      const user = new User({
        _id: userId,
        username,
        email,
        password,
        personalInviteCode, // Keep for backward compatibility
        personalInviteCodes: [{
          code: personalInviteCode,
          isActive: true,
          label: 'Primary',
          createdAt: new Date(),
          usageCount: 0
        }],
        parentInviteCode: resolvedParentCode || undefined,
        parentInviteCodeId: parentInviteCodeId || undefined, // Track which specific code was used
        ...(await inviteAttributionForSignup(invite, {
          tag: req.body?.inviteTag,
          placeId: req.body?.invitePlaceId,
        })),
        cellPhone: cellPhone || '',
        givenName: givenName || '',
        familyName: familyName || '',
        homeLocation: homeLocationData,
        secondaryLocation: secondaryLocationData
      });
      await user.save();

      await applyInviteUsage({
        inviter,
        inviteCodeObj,
        code: resolvedParentCode,
        isInviterAdmin,
      });
      
      // Set profile picture URL using custom domain (R2_PUBLIC_URL)
      // req.file.key contains the S3 key, use it with getPublicUrl for custom domain
      const profilePic = req.file 
        ? (req.file.key ? getPublicUrl(req.file.key) : (req.file.location || getPublicUrl(`profile-pictures/${req.file.filename}`)))
        : null;
      user.profilePic = profilePic;
      await user.save();
      
      console.log('User registered successfully:', user.username, user.uuid);

      // Auto-join new user to Global Party
      try {
        const Party = require('../models/Party');
        await Party.joinUserToGlobalParty(user);
        console.log('✅ Auto-joined new user to Global Party:', user.username);
      } catch (globalPartyError) {
        console.error('Failed to auto-join user to Global Party:', globalPartyError);
        // Don't fail registration if Global Party join fails
      }

      // Send email notification to admin
      try {
        await sendUserRegistrationNotification(user);
      } catch (emailError) {
        console.error('Failed to send registration notification email:', emailError);
        // Don't fail the request if email fails
      }

      // Send email verification if user has email
      if (user.email) {
        try {
          const token = user.generateEmailVerificationToken();
          await user.save();
          await sendEmailVerification(user, token);
        } catch (emailError) {
          console.error('Failed to send email verification:', emailError);
          // Don't fail the request if email verification fails
        }
      }

      const issued = await issueAuthSession(user);

      const { withWelcomeCreditOffer } = require('../utils/betaCreditHelper');
      res.status(201).json({
        message: 'User registered successfully',
        token: issued.token,
        refreshToken: issued.refreshToken,
        user: withWelcomeCreditOffer(user),
      });
    } catch (error) {
      console.error('Error registering user:', error.message);
      res.status(500).json({ error: 'Error registering user', details: error.message });
    }
  }
);

// Login user
router.post(
  '/login',
  [
    loginIpLimit,
    check('password').notEmpty().withMessage('Password is required'),
    body().custom((_, { req }) => {
      const identifier = (req.body.identifier || req.body.email || '').trim();
      if (!identifier) {
        throw new Error('Email or username is required');
      }
      if (identifier.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
        throw new Error('Valid email is required');
      }
      return true;
    }),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ error: 'Invalid credentials format', details: errors.array() });
      }

      const identifier = (req.body.identifier || req.body.email || '').trim();
      const { password } = req.body;
      
      // Known and unknown accounts must be indistinguishable here: same
      // responses, same counters, and a bcrypt comparison either way.
      const user = await User.findByLoginIdentifier(identifier);
      const throttleKey = loginThrottle.pairKey({ user, identifier, ip: req.ip });

      const lockedUntil = loginThrottle.getPairLock(throttleKey) || loginThrottle.getAccountLock(user);
      if (lockedUntil) {
        return res.status(423).json(loginThrottle.lockedResponse(lockedUntil));
      }

      const isPasswordValid = user?.password
        ? await user.comparePassword(password)
        : await bcrypt.compare(String(password), await getDummyPasswordHash()).then(() => false);

      if (!isPasswordValid) {
        console.log('Login attempt failed: invalid credentials');
        const pair = loginThrottle.recordPairFailure(throttleKey);
        if (user) {
          loginThrottle.recordAccountFailure(user);
          await user.save();
        }
        if (pair.lockedUntil) {
          return res.status(423).json(loginThrottle.lockedResponse(pair.lockedUntil));
        }
        return res.status(401).json({
          error: 'Invalid email, password or username',
          failedAttempts: pair.failedAttempts,
          remainingAttempts: pair.remainingAttempts,
        });
      }

      // Only reveal suspension to someone who knows the password.
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account is inactive. Please contact support.', code: 'ACCOUNT_INACTIVE' });
      }

      loginThrottle.clearPair(throttleKey);
      user.failedLoginAttempts = 0;
      user.accountLockedUntil = null;
      user.lastFailedLoginAttempt = null;
      user.lastLoginAt = new Date();
      await user.save();
      
      const issued = await issueAuthSession(user);

      console.log(`✅ Login successful for user: ${user.username} (${user.email})`);
      const { withWelcomeCreditOffer } = require('../utils/betaCreditHelper');
      res.json({
        message: 'Login successful!',
        token: issued.token,
        refreshToken: issued.refreshToken,
        user: withWelcomeCreditOffer(user),
      });
    } catch (error) {
      console.error('Login error:', error);
      // Don't expose error details in production for security
      const isDevelopment = process.env.NODE_ENV !== 'production';
      res.status(500).json({ 
        error: 'An error occurred during login. Please try again.',
        ...(isDevelopment && { details: error.message })
      });
    }
  }
);

// Get user profile
router.get('/profile', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    // Calculate user statistics
    const Bid = require('../models/Bid');
    const userBids = await Bid.find({ userId: user._id }).select('amount').lean();
    
    const globalUserBids = userBids.length;
    const totalAmountBid = userBids.reduce((sum, bid) => sum + bid.amount, 0);
    const globalUserBidAvg = globalUserBids > 0 ? totalAmountBid / globalUserBids : 0;
    
    // Calculate global user aggregate rank (simplified)
    const userAggregateRank = await User.countDocuments();
    
    // Add statistics to user object
    const { withWelcomeCreditOffer } = require('../utils/betaCreditHelper');
    const { attachFoundingProfileFields } = require('../utils/foundingCreators');
    const { stripSensitiveUserFields } = require('../utils/userSanitizer');
    const safeUser = stripSensitiveUserFields(user.toObject());
    const userWithStats = withWelcomeCreditOffer(await attachFoundingProfileFields({
      ...safeUser,
      hasPassword: Boolean(user.password),
      globalUserAggregateRank: userAggregateRank,
      globalUserBidAvg: globalUserBidAvg,
      globalUserBids: globalUserBids,
    }));
    
    res.json({ message: 'User profile', user: userWithStats });
  } catch (error) {
    res.status(500).json({ error: 'Error ing user profile', details: error.message });
  }
});

// Change password while signed in. Signs out every other session; the caller
// gets a fresh token. Accounts without a password use the emailed reset link.
router.post('/me/password', authMiddleware, changePasswordLimit, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current and new password are required' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!user.password) {
      return res.status(400).json({
        error: 'Your account doesn\u2019t have a password yet. Use the emailed link to set one.',
        code: 'NO_PASSWORD',
      });
    }

    // 400 rather than 401 so clients don't treat it as an expired session.
    if (!(await user.comparePassword(currentPassword))) {
      return res.status(400).json({ error: 'Current password is incorrect', code: 'INVALID_CURRENT_PASSWORD' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current one', code: 'SAME_PASSWORD' });
    }

    const passwordProblem = await checkNewPassword(
      newPassword,
      { username: user.username, email: user.email },
      req.body.acceptPasswordWarnings
    );
    if (passwordProblem) {
      return res.status(passwordProblem.status).json(passwordProblem.body);
    }

    user.setPassword(newPassword);
    await user.save();
    await revokeAllAuthSessions(user._id);
    const issued = await issueAuthSession(user);

    sendPasswordChangedNotification(user).catch(() => {});

    res.json({
      message: 'Password changed. Other devices have been signed out.',
      token: issued.token,
      refreshToken: issued.refreshToken,
    });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

const { isExpoPushToken } = require('../services/pushService');
const MAX_PUSH_DEVICES = 8;

router.post('/me/push-devices', authMiddleware, async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const platform = req.body?.platform === 'ios' ? 'ios' : req.body?.platform === 'android' ? 'android' : null;
    if (!isExpoPushToken(token) || !platform) {
      return res.status(400).json({ error: 'A valid Expo push token and platform are required' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // A device token belongs to whoever signed in last on that device.
    await User.updateMany(
      { _id: { $ne: user._id }, 'pushDevices.token': token },
      { $pull: { pushDevices: { token } } }
    );

    if (!Array.isArray(user.pushDevices)) user.pushDevices = [];
    const existing = user.pushDevices.find((device) => device.token === token);
    if (existing) {
      existing.updatedAt = new Date();
      existing.platform = platform;
    } else {
      user.pushDevices.push({ token, platform, updatedAt: new Date() });
      if (user.pushDevices.length > MAX_PUSH_DEVICES) {
        user.pushDevices = user.pushDevices
          .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
          .slice(0, MAX_PUSH_DEVICES);
      }
    }

    if (!user.preferences) user.preferences = {};
    if (!user.preferences.notifications) user.preferences.notifications = {};
    user.preferences.notifications.push = true;
    await user.save();

    res.json({ success: true, hasPushDevice: true });
  } catch (error) {
    console.error('Error registering push device:', error);
    res.status(500).json({ error: 'Failed to register push device' });
  }
});

router.delete('/me/push-devices', authMiddleware, async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (token) {
      user.pushDevices = (user.pushDevices || []).filter((device) => device.token !== token);
    } else {
      user.pushDevices = [];
    }
    await user.save();
    res.json({ success: true, hasPushDevice: (user.pushDevices || []).length > 0 });
  } catch (error) {
    console.error('Error removing push device:', error);
    res.status(500).json({ error: 'Failed to remove push device' });
  }
});

// Ambassador counts for the signed-in user. Empty program membership returns status none.
router.get('/me/ambassador', authMiddleware, async (req, res) => {
  try {
    const {
      isAmbassadorProgramMember,
      ambassadorClientFields,
      summarizeForInviter,
    } = require('../utils/ambassador');
    const user = await User.findById(req.user._id)
      .select('username ambassador artistEscrowHistory');
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!isAmbassadorProgramMember(user)) {
      return res.json({ status: 'none', ambassador: null });
    }
    const { summary } = await summarizeForInviter(user);
    res.json({
      status: user.ambassador.status,
      ambassador: ambassadorClientFields(user, summary),
    });
  } catch (error) {
    console.error('Error fetching ambassador summary:', error);
    res.status(500).json({ error: 'Failed to fetch ambassador summary' });
  }
});

// Get list of users invited by the current user
router.get('/invited', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const codes = user.getActiveInviteCodes().map((ic) => ic.code);
    if (user.personalInviteCode && !codes.includes(user.personalInviteCode)) {
      codes.push(user.personalInviteCode);
    }

    const invitedQuery = {
      $or: [
        { invitedByUserId: user._id },
        ...(codes.length ? [{ parentInviteCode: { $in: codes } }] : []),
      ],
    };

    const invitedUsers = await User.find(invitedQuery)
    .select('-password -passwordResetToken -passwordResetExpires -emailVerificationToken -emailVerificationExpires')
    .sort({ createdAt: -1 })
    .lean();

    const { attachAffiliateInviteStats } = require('../utils/artistInviteAffiliate');
    const {
      isAmbassadorProgramMember,
      ambassadorClientFields,
      buildAmbassadorSummary,
    } = require('../utils/ambassador');
    const enriched = await attachAffiliateInviteStats(user, invitedUsers);
    const ambassador = isAmbassadorProgramMember(user)
      ? ambassadorClientFields(user, await buildAmbassadorSummary(user, enriched))
      : null;
    
    res.json({ 
      invitedUsers: enriched,
      count: enriched.length,
      ambassador,
    });
  } catch (error) {
    console.error('Error fetching invited users:', error);
    res.status(500).json({ error: 'Error fetching invited users', details: error.message });
  }
});

// @route   GET /api/users/founding-creators
// @desc    Public Founding Creators program status (cap, claimed, remaining)
// @access  Public
router.get('/founding-creators', async (req, res) => {
  try {
    const {
      getProgramStatus,
      FOUNDING_CREATOR_CAP,
      FOUNDING_UPLOAD_QUOTA_MB,
    } = require('../utils/foundingCreators');
    const { AFFILIATE_SHARE_PERCENT } = require('../utils/artistInviteAffiliate');
    const status = await getProgramStatus();
    res.json({
      ...status,
      affiliatePercent: AFFILIATE_SHARE_PERCENT,
      affiliateExclusiveToFounding: true,
      description:
        `Founding seats are claimed when an eligible creator uploads their own music, up to ${FOUNDING_CREATOR_CAP}. `
        + `A valid invite code or an approved request makes you eligible. `
        + `Perks: ${FOUNDING_UPLOAD_QUOTA_MB} MB upload allowance. `
        + `Founding creators with a complete verified profile earn ${AFFILIATE_SHARE_PERCENT}% of an invited artist's paid tips `
        + `for 12 months after that artist is verified, from Tuneable's share, on music they upload themselves. `
        + `Founding status is not equity or ownership.`,
    });
  } catch (error) {
    console.error('Error fetching founding creators status:', error);
    res.status(500).json({ error: 'Failed to fetch founding creators status' });
  }
});

// @route   GET /api/users/me/founding-creator
// @desc    Current user's founding status + upload allowance usage
// @access  Private
router.get('/me/founding-creator', authMiddleware, async (req, res) => {
  try {
    const { attachFoundingProfileFields, getProgramStatus, isFoundingSeatEligible } = require('../utils/foundingCreators');
    const user = await User.findById(req.user._id).select(
      'username isFoundingCreator foundingSeatNumber foundingSeatAssignedAt foundingUploadQuotaBytes foundingEligible foundingEligibilitySource foundingRequestStatus foundingRequestNote parentInviteCode invitedByUserId'
    );
    if (!user) return res.status(404).json({ error: 'User not found' });
    const enriched = await attachFoundingProfileFields(user);
    const program = await getProgramStatus();
    let inviterUsername = null;
    if (user.parentInviteCode) {
      const inviter = await User.findByInviteCode(user.parentInviteCode);
      inviterUsername = inviter?.username || null;
    }
    res.json({
      isFoundingCreator: enriched.isFoundingCreator,
      foundingSeatNumber: enriched.foundingSeatNumber,
      foundingSeatAssignedAt: enriched.foundingSeatAssignedAt,
      uploadQuotaBytes: enriched.foundingUploadQuotaBytes,
      uploadUsedBytes: enriched.foundingUploadUsedBytes,
      uploadRemainingBytes: enriched.foundingUploadRemainingBytes,
      eligible: isFoundingSeatEligible(user),
      foundingEligibilitySource: user.foundingEligibilitySource || null,
      foundingRequestStatus: user.foundingRequestStatus || 'none',
      foundingRequestNote: user.foundingRequestNote || null,
      parentInviteCode: user.parentInviteCode || null,
      inviterUsername,
      program,
    });
  } catch (error) {
    console.error('Error fetching founding creator profile:', error);
    res.status(500).json({ error: 'Failed to fetch founding creator profile' });
  }
});

// @route   POST /api/users/me/founding-invite
// @desc    Attach an invite code and become eligible for a founding seat
// @access  Private
router.post('/me/founding-invite', authMiddleware, async (req, res) => {
  try {
    const { attachInviteForFounding } = require('../utils/inviteSignup');
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const result = await attachInviteForFounding(user, req.body?.code, {
      tag: req.body?.inviteTag,
      placeId: req.body?.invitePlaceId,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    res.json({
      message: 'Invite saved. Upload your own music to claim a founding seat while seats remain.',
      code: result.code,
      inviterUsername: result.inviterUsername,
      eligible: true,
    });
  } catch (error) {
    console.error('Error attaching founding invite:', error);
    res.status(500).json({ error: 'Failed to save invite code' });
  }
});

// @route   POST /api/users/me/founding-request
// @desc    Ask to become eligible for a founding seat (does not grant one)
// @access  Private
router.post('/me/founding-request', authMiddleware, async (req, res) => {
  try {
    const { isFoundingSeatEligible } = require('../utils/foundingCreators');
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.isFoundingCreator) {
      return res.status(400).json({ error: 'You already have a founding creator seat' });
    }
    if (isFoundingSeatEligible(user)) {
      return res.status(400).json({ error: 'You are already eligible for a founding seat' });
    }
    if (user.foundingRequestStatus === 'pending') {
      return res.json({
        message: 'You already have a pending founding request.',
        foundingRequestStatus: 'pending',
        alreadyPending: true,
      });
    }

    const rawNote = req.body?.note;
    let note = '';
    if (rawNote != null && rawNote !== '') {
      if (typeof rawNote !== 'string') {
        return res.status(400).json({ error: 'Note must be text' });
      }
      note = rawNote.trim();
      if (note.length > 500) {
        return res.status(400).json({ error: 'Note must be 500 characters or fewer' });
      }
    }

    user.foundingRequestStatus = 'pending';
    user.foundingRequestNote = note || null;
    user.foundingRequestedAt = new Date();
    user.foundingRequestReviewedAt = null;
    user.foundingRequestReviewedBy = null;
    await user.save();

    res.status(201).json({
      message: 'Request sent. You can still finish signup and upload. A seat is claimed only if this is approved.',
      foundingRequestStatus: 'pending',
    });
  } catch (error) {
    console.error('Error submitting founding request:', error);
    res.status(500).json({ error: 'Failed to submit founding request' });
  }
});

// @route   GET /api/users/admin/founding-requests
// @desc    List founding-seat requests
// @access  Private (Admin)
router.get('/admin/founding-requests', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status)
      ? req.query.status
      : 'pending';
    const requests = await User.find({ foundingRequestStatus: status })
      .select('username email creatorProfile.artistName foundingRequestNote foundingRequestedAt foundingRequestStatus foundingEligible isFoundingCreator')
      .sort({ foundingRequestedAt: -1 })
      .limit(100)
      .lean();
    res.json({
      requests: requests.map((user) => ({
        userId: user._id,
        username: user.username,
        email: user.email,
        artistName: user.creatorProfile?.artistName || null,
        note: user.foundingRequestNote || '',
        requestedAt: user.foundingRequestedAt,
        status: user.foundingRequestStatus,
        eligible: Boolean(user.foundingEligible),
        isFoundingCreator: Boolean(user.isFoundingCreator),
      })),
    });
  } catch (error) {
    console.error('Error listing founding requests:', error);
    res.status(500).json({ error: 'Failed to list founding requests' });
  }
});

// @route   POST /api/users/admin/founding-requests/:userId/review
// @desc    Approve or reject a founding-seat request. Approval makes them eligible; the seat is still claimed on upload.
// @access  Private (Admin)
router.post('/admin/founding-requests/:userId/review', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    const action = req.body?.action;
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'Action must be approve or reject' });
    }
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.foundingRequestStatus !== 'pending' && user.foundingRequestStatus !== 'rejected' && action === 'approve') {
      if (user.foundingRequestStatus === 'approved' || user.foundingEligible) {
        return res.json({
          message: 'Already eligible',
          foundingRequestStatus: user.foundingRequestStatus || 'none',
          eligible: true,
        });
      }
    }

    user.foundingRequestReviewedAt = new Date();
    user.foundingRequestReviewedBy = req.user._id;

    if (action === 'approve') {
      if (user.isFoundingCreator) {
        return res.status(400).json({ error: 'This user already has a founding seat' });
      }
      user.foundingRequestStatus = 'approved';
      user.foundingEligible = true;
      if (!user.foundingEligibleAt) user.foundingEligibleAt = new Date();
      if (!user.foundingEligibilitySource) user.foundingEligibilitySource = 'approved_request';
    } else {
      user.foundingRequestStatus = 'rejected';
      if (user.foundingEligibilitySource !== 'invite' && !user.parentInviteCode && !user.invitedByUserId) {
        user.foundingEligible = false;
      }
    }

    await user.save();
    res.json({
      message: action === 'approve'
        ? 'Approved. They claim a seat when they upload their own music, if one is left.'
        : 'Request rejected.',
      foundingRequestStatus: user.foundingRequestStatus,
      eligible: Boolean(user.foundingEligible) || Boolean(user.parentInviteCode) || Boolean(user.invitedByUserId),
    });
  } catch (error) {
    console.error('Error reviewing founding request:', error);
    res.status(500).json({ error: 'Failed to review founding request' });
  }
});

// @route   POST /api/users/admin/backfill-founding-creators
// @desc    Assign founding seats to earliest original uploaders (admin)
// @access  Private (Admin)
router.post('/admin/backfill-founding-creators', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { backfillFoundingSeats } = require('../utils/foundingCreators');
    const result = await backfillFoundingSeats();
    res.json({ message: 'Founding creator backfill complete', ...result });
  } catch (error) {
    console.error('Error backfilling founding creators:', error);
    res.status(500).json({ error: 'Failed to backfill founding creators' });
  }
});

// @route   GET /api/users/admin/ambassadors
// @desc    Ambassadors with signup / verified-creator / window stats
// @access  Private (Admin)
router.get('/admin/ambassadors', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { listAmbassadorRows } = require('../utils/ambassador');
    const ambassadors = await listAmbassadorRows();
    res.json({ ambassadors });
  } catch (error) {
    console.error('Error listing ambassadors:', error);
    res.status(500).json({ error: 'Failed to list ambassadors' });
  }
});

// @route   POST /api/users/admin/ambassadors
// @desc    Grant or update ambassador status by username or email
// @access  Private (Admin)
router.post('/admin/ambassadors', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { setAmbassadorStatus } = require('../utils/ambassador');
    const result = await setAmbassadorStatus({
      identifier: req.body?.identifier,
      status: req.body?.status,
      note: req.body?.note,
      adminId: req.user._id,
    });
    if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
    const message = result.ambassador.hasInviteCode
      ? `Ambassador status set to ${result.ambassador.status} for ${result.ambassador.username}`
      : `${result.ambassador.username} is ${result.ambassador.status}, but they have no invite code yet`;
    res.json({ message, ambassador: result.ambassador });
  } catch (error) {
    console.error('Error setting ambassador status:', error);
    res.status(500).json({ error: 'Failed to update ambassador status' });
  }
});

// @route   PATCH /api/users/admin/ambassadors/:userId
// @desc    Update an ambassador's status or note
// @access  Private (Admin)
router.patch('/admin/ambassadors/:userId', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { setAmbassadorStatus } = require('../utils/ambassador');
    const result = await setAmbassadorStatus({
      userId: req.params.userId,
      status: req.body?.status,
      note: req.body?.note,
      adminId: req.user._id,
    });
    if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
    res.json({
      message: `Ambassador status set to ${result.ambassador.status} for ${result.ambassador.username}`,
      ambassador: result.ambassador,
    });
  } catch (error) {
    console.error('Error updating ambassador:', error);
    res.status(500).json({ error: 'Failed to update ambassador status' });
  }
});

// @route   GET /api/users/admin/ambassadors/:userId/invitees
// @desc    Signups counted for this ambassador (stamped while they were active)
// @access  Private (Admin)
router.get('/admin/ambassadors/:userId/invitees', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { summarizeForInviter, isAmbassadorProgramMember } = require('../utils/ambassador');
    const User = require('../models/User');
    const user = await User.findById(req.params.userId)
      .select('username ambassador artistEscrowHistory');
    if (!user || !isAmbassadorProgramMember(user)) {
      return res.status(404).json({ error: 'Ambassador not found' });
    }
    const { summary, invitees } = await summarizeForInviter(user);
    res.json({
      userId: String(user._id),
      username: user.username,
      status: user.ambassador.status,
      ...summary,
      invitees,
    });
  } catch (error) {
    console.error('Error fetching ambassador invitees:', error);
    res.status(500).json({ error: 'Failed to fetch ambassador invitees' });
  }
});

// @route   POST /api/users/admin/ambassadors/:userId/assignments
// @desc    Assign a tag, a place, or both to an ambassador
// @access  Private (Admin)
router.post('/admin/ambassadors/:userId/assignments', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { addAmbassadorAssignment } = require('../utils/ambassador');
    const result = await addAmbassadorAssignment({
      userId: req.params.userId,
      tag: req.body?.tag,
      place: req.body?.place,
      adminId: req.user._id,
    });
    if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
    res.status(201).json({
      message: 'Beat assigned',
      ambassador: result.ambassador,
    });
  } catch (error) {
    console.error('Error assigning ambassador beat:', error);
    res.status(500).json({ error: 'Failed to assign beat' });
  }
});

// @route   PATCH /api/users/admin/ambassadors/:userId/assignments/:assignmentId
// @desc    Pause, revoke, or reactivate one beat
// @access  Private (Admin)
router.patch('/admin/ambassadors/:userId/assignments/:assignmentId', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { setAssignmentStatus } = require('../utils/ambassador');
    const result = await setAssignmentStatus({
      userId: req.params.userId,
      assignmentId: req.params.assignmentId,
      status: req.body?.status,
    });
    if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
    res.json({
      message: 'Beat updated',
      ambassador: result.ambassador,
    });
  } catch (error) {
    console.error('Error updating ambassador beat:', error);
    res.status(500).json({ error: 'Failed to update beat' });
  }
});

// Shared helper to fetch tune library for a user by their MongoDB _id
async function fetchTuneLibraryForUser(user, { authenticated = false, viewerUserId = null } = {}) {
    
    const Bid = require('../models/Bid');
    const Media = require('../models/Media');
    const TOP_LIBRARY_SUPPORTERS = 8;
    
    // Active bids for this user only. Supporters on each tune are aggregated
    // separately so a large library does not pull every bid on every tune.
    const userBids = await Bid.find({ 
      userId: user._id,
      status: 'active'
    })
      .select('mediaId amount createdAt mediaTitle mediaArtist mediaCoverArt mediaDuration')
      .lean();
    
    // Group bids by mediaId and calculate aggregates
    const mediaAggregates = {};
    
    userBids.forEach(bid => {
      // Skip bids without mediaId
      if (!bid.mediaId) {
        console.warn('Bid missing mediaId:', bid._id);
        return;
      }
      
      const mediaId = bid.mediaId.toString();
      
      if (!mediaAggregates[mediaId]) {
        mediaAggregates[mediaId] = {
          mediaId: mediaId,
          userBidTotal: 0,
          bidCount: 0,
          lastBidAt: bid.createdAt,
          firstBidAt: bid.createdAt,
          // Store denormalized fields from bid for fallback when Media doc not found
          mediaTitle: bid.mediaTitle,
          mediaArtist: bid.mediaArtist,
          mediaCoverArt: bid.mediaCoverArt,
          mediaDuration: bid.mediaDuration
        };
      }
      
      mediaAggregates[mediaId].userBidTotal += bid.amount || 0;
      mediaAggregates[mediaId].bidCount += 1;
      
      if (new Date(bid.createdAt) > new Date(mediaAggregates[mediaId].lastBidAt)) {
        mediaAggregates[mediaId].lastBidAt = bid.createdAt;
      }
      if (new Date(bid.createdAt) < new Date(mediaAggregates[mediaId].firstBidAt)) {
        mediaAggregates[mediaId].firstBidAt = bid.createdAt;
      }
    });

    // Creator profiles also list music they own or are credited on, even with no tips.
    // A 0% mediaOwners row with no credit is a library-import placeholder, not a release.
    const profileRoles = Array.isArray(user?.role) ? user.role : [];
    if (profileRoles.includes('creator')) {
      const ownerMatchId = mongoose.Types.ObjectId.isValid(user._id)
        ? new mongoose.Types.ObjectId(user._id)
        : user._id;
      const catalogMedia = await Media.find({
        status: { $nin: ['deleted', 'vetoed'] },
        $or: [
          { 'mediaOwners.userId': ownerMatchId },
          ...PROFILE_CREDIT_ROLES.map((role) => ({ [`${role}.userId`]: ownerMatchId })),
        ],
      })
        .select(`_id createdAt uploadedAt mediaOwners ${PROFILE_CREDIT_ROLES.join(' ')}`)
        .lean();

      catalogMedia.forEach((mediaDoc) => {
        const mediaId = mediaDoc._id.toString();
        if (!belongsOnCreatorLibrary(mediaDoc, user._id)) return;
        if (mediaAggregates[mediaId]) return;
        const addedAt = mediaDoc.uploadedAt || mediaDoc.createdAt || new Date(0);
        mediaAggregates[mediaId] = {
          mediaId,
          userBidTotal: 0,
          bidCount: 0,
          lastBidAt: addedAt,
          firstBidAt: addedAt,
          mediaTitle: null,
          mediaArtist: null,
          mediaCoverArt: null,
          mediaDuration: null,
        };
      });
    }

    if (Object.keys(mediaAggregates).length === 0) {
      return { library: [], total: 0 };
    }
    
    // Get all unique media IDs
    const mediaIds = Object.keys(mediaAggregates)
      .map(id => {
        if (mongoose.Types.ObjectId.isValid(id)) {
          return new mongoose.Types.ObjectId(id);
        }
        return id;
      })
      .filter(id => id !== null && id !== undefined);
    
    if (mediaIds.length === 0) {
      return { library: [], total: 0 };
    }
    
    const ownerId = user._id;
    const viewerIsOwner =
      Boolean(viewerUserId) && String(viewerUserId) === String(ownerId);
    const viewerDiffers =
      viewerUserId && String(viewerUserId) !== String(ownerId);
    const ownerObjectId = mongoose.Types.ObjectId.isValid(ownerId)
      ? new mongoose.Types.ObjectId(ownerId)
      : ownerId;

    const [mediaItems, tuneBytesByMedia, userTuneBytesByMedia, supporterStats, viewerTotals] = await Promise.all([
      Media.find({ _id: { $in: mediaIds } })
        .select('title artist featuring creatorDisplay host author coverArt duration waveformPeaks bpm releaseDate releaseYear primaryLocation globalMediaAggregate globalMediaAggregateTop globalMediaAggregateTopUser uuid slug _id tags contentForm contentType sources rightsStatus rightsCleared podcastSeries createdAt uploadedAt')
        .populate('podcastSeries', 'title')
        .populate('globalMediaAggregateTopUser', 'username uuid _id')
        .lean(),
      // Media cards show TuneBytes the track generated from every tip, not
      // only what this profile user earned by tipping it themselves.
      sumConfirmedTuneBytesByMediaId(mediaIds).catch((tuneBytesError) => {
        console.error('Error fetching TuneBytes:', tuneBytesError);
        return new Map();
      }),
      // Personal earnings stay off other people's libraries.
      viewerIsOwner
        ? require('../models/TuneBytesTransaction').aggregate([
            {
              $match: {
                userId: ownerObjectId,
                status: 'confirmed',
                mediaId: { $in: mediaIds },
              },
            },
            {
              $group: {
                _id: '$mediaId',
                totalTuneBytes: { $sum: '$tuneBytesEarned' },
              },
            },
          ]).catch((tuneBytesError) => {
            console.error('Error fetching viewer TuneBytes:', tuneBytesError);
            return [];
          })
        : Promise.resolve([]),
      // Top supporters per tune, plus bid/tipper counts. Avoids loading every bid.
      Bid.aggregate([
        {
          $match: {
            mediaId: { $in: mediaIds },
            status: 'active',
          },
        },
        {
          $group: {
            _id: { mediaId: '$mediaId', userId: '$userId' },
            totalAmount: { $sum: '$amount' },
            bidCount: { $sum: 1 },
          },
        },
        {
          $group: {
            _id: '$_id.mediaId',
            totalBidCount: { $sum: '$bidCount' },
            supporterCount: { $sum: 1 },
            supporters: {
              $topN: {
                n: TOP_LIBRARY_SUPPORTERS,
                sortBy: { totalAmount: -1 },
                output: {
                  userId: '$_id.userId',
                  amount: '$totalAmount',
                },
              },
            },
          },
        },
      ]).catch((bidsError) => {
        console.error('Error aggregating library supporters:', bidsError);
        return [];
      }),
      viewerDiffers
        ? Bid.aggregate([
            {
              $match: {
                userId: viewerUserId,
                status: 'active',
                mediaId: { $in: mediaIds },
              },
            },
            {
              $group: {
                _id: '$mediaId',
                totalAmount: { $sum: '$amount' },
              },
            },
          ]).catch((viewerError) => {
            console.error('Error fetching viewer library totals:', viewerError);
            return [];
          })
        : Promise.resolve([]),
    ]);

    const mediaLookup = {};
    mediaItems.forEach(media => {
      mediaLookup[media._id.toString()] = media;
    });

    const tuneBytesLookup = tuneBytesByMedia instanceof Map ? tuneBytesByMedia : new Map();
    const userTuneBytesLookup = new Map();
    if (viewerIsOwner && Array.isArray(userTuneBytesByMedia)) {
      userTuneBytesByMedia.forEach((item) => {
        if (item?._id) userTuneBytesLookup.set(item._id.toString(), item.totalTuneBytes || 0);
      });
    }

    const supporterLookup = {};
    const supporterUserIds = [];
    const seenSupporterIds = new Set();
    const rememberUserId = (id) => {
      if (!id) return;
      const key = id.toString();
      if (seenSupporterIds.has(key)) return;
      seenSupporterIds.add(key);
      supporterUserIds.push(id);
    };
    rememberUserId(ownerId);
    supporterStats.forEach(row => {
      if (!row?._id) return;
      supporterLookup[row._id.toString()] = row;
      (row.supporters || []).forEach(supporter => rememberUserId(supporter.userId));
    });

    const supporterUsers = supporterUserIds.length
      ? await User.find({ _id: { $in: supporterUserIds } })
          .select('username profilePic uuid')
          .lean()
      : [];
    const supporterUserLookup = {};
    supporterUsers.forEach(doc => {
      supporterUserLookup[doc._id.toString()] = doc;
    });

    const viewerTotalLookup = {};
    viewerTotals.forEach(row => {
      if (row?._id) viewerTotalLookup[row._id.toString()] = row.totalAmount || 0;
    });

    const toSupporterBid = (userId, amount) => {
      const key = userId?.toString();
      const doc = key ? supporterUserLookup[key] : null;
      if (!doc?.username) return null;
      return {
        userId: {
          _id: key,
          uuid: doc.uuid,
          username: doc.username,
          profilePic: doc.profilePic,
        },
        amount: amount || 0,
        status: 'active',
      };
    };
    
    // Build library items (use Media when found, else fallback to bid denormalized data)
    const library = Object.values(mediaAggregates)
      .map(aggregate => {
        const media = mediaLookup[aggregate.mediaId];
        let title, artist, coverArt, duration, bpm, releaseDate, releaseYear, primaryLocation, tags, globalMediaAggregate, mediaUuid, slug, contentForm, sources, createdAt;
        let playability = {};

        if (media) {
          title = media.title || 'Unknown Title';
          artist = resolveCreatorDisplay(media);
          coverArt = media.coverArt || null;
          duration = media.duration || null;
          bpm = media.bpm || null;
          releaseDate = media.releaseDate || null;
          releaseYear = media.releaseYear ?? null;
          primaryLocation = media.primaryLocation || null;
          tags = media.tags || [];
          globalMediaAggregate = media.globalMediaAggregate || 0;
          mediaUuid = media.uuid || media._id?.toString() || media._id;
          slug = media.slug || null;
          contentForm = media.contentForm || [];
          playability = enrichMediaWithPlayability(media, { authenticated });
          sources = playability.sources || {};
          createdAt = media.createdAt || media.uploadedAt || aggregate.lastBidAt || null;
        } else {
          // Fallback: Media doc not found (deleted, migration, etc.) - use denormalized bid data
          console.warn('Media not found for mediaId:', aggregate.mediaId, '- using bid denormalized data');
          title = aggregate.mediaTitle || 'Unknown Title';
          artist = aggregate.mediaArtist || 'Unknown Artist';
          coverArt = aggregate.mediaCoverArt || null;
          duration = aggregate.mediaDuration || null;
          bpm = null;
          releaseDate = null;
          releaseYear = null;
          primaryLocation = null;
          tags = [];
          globalMediaAggregate = aggregate.userBidTotal || 0; // Best we have without Media
          mediaUuid = aggregate.mediaId;
          slug = null;
          contentForm = [];
          sources = {};
          createdAt = aggregate.lastBidAt || null;
        }

        try {
          const supporterStat = supporterLookup[aggregate.mediaId] || {};
          const totalBidCount = supporterStat.totalBidCount || aggregate.bidCount || 1;
          const globalMediaAggregateAvg = totalBidCount > 0
            ? globalMediaAggregate / totalBidCount
            : 0;
          const bids = [];
          const includedSupporterIds = new Set();
          (supporterStat.supporters || []).forEach(supporter => {
            const bid = toSupporterBid(supporter.userId, supporter.amount);
            const id = bid?.userId?._id;
            if (!bid || !id || includedSupporterIds.has(id)) return;
            includedSupporterIds.add(id);
            bids.push(bid);
          });
          const ownerKey = String(ownerId);
          if (!includedSupporterIds.has(ownerKey) && (aggregate.userBidTotal || 0) > 0) {
            const ownerBid = toSupporterBid(ownerId, aggregate.userBidTotal || 0);
            if (ownerBid) bids.push(ownerBid);
          }
          if (viewerDiffers) {
            const viewerKey = String(viewerUserId);
            const viewerAmount = viewerTotalLookup[aggregate.mediaId] || 0;
            if (viewerAmount > 0 && !includedSupporterIds.has(viewerKey)) {
              bids.push({
                userId: { _id: viewerKey },
                amount: viewerAmount,
                status: 'active',
              });
            }
          }

          return {
            mediaId: aggregate.mediaId,
            mediaUuid,
            slug,
            title,
            artist,
            coverArt,
            duration,
            waveformPeaks: Array.isArray(media?.waveformPeaks) && media.waveformPeaks.length
              ? media.waveformPeaks
              : undefined,
            bpm,
            releaseDate,
            releaseYear,
            primaryLocation,
            tags,
            contentForm: contentForm || [],
            sources,
            rightsStatus: media?.rightsStatus,
            rightsCleared: media?.rightsCleared,
            ...playability,
            globalMediaAggregate,
            globalMediaAggregateAvg,
            globalMediaAggregateTop: media?.globalMediaAggregateTop || 0,
            globalMediaAggregateTopUser: media?.globalMediaAggregateTopUser || null,
            globalUserMediaAggregate: aggregate.userBidTotal || 0,
            bidCount: aggregate.bidCount || 0,
            viewerTipped: viewerUserId
              ? (viewerDiffers
                ? (viewerTotalLookup[aggregate.mediaId] || 0) > 0
                : (aggregate.userBidTotal || 0) > 0)
              : false,
            ...libraryTuneByteFields(
              tuneBytesFor(tuneBytesLookup, aggregate.mediaId),
              tuneBytesFor(userTuneBytesLookup, aggregate.mediaId),
              { includeUserEarned: viewerIsOwner },
            ),
            supporterCount: supporterStat.supporterCount || bids.length,
            lastBidAt: aggregate.lastBidAt,
            firstBidAt: aggregate.firstBidAt,
            createdAt,
            bids,
          };
        } catch (buildError) {
          console.error('Error building library item for mediaId:', aggregate.mediaId, buildError);
          return null;
        }
      })
      .filter(item => item !== null);
    
    // Sort by last bid date (most recent first) by default
    library.sort((a, b) => {
      try {
        return new Date(b.lastBidAt).getTime() - new Date(a.lastBidAt).getTime();
      } catch (sortError) {
        return 0;
      }
    });

    const { stampViewerHeard } = require('../utils/listenState');
    const heardLibrary = await stampViewerHeard(library, viewerUserId);
    
    return { library: heardLibrary, total: heardLibrary.length };
}

async function buildPlaybackQueueResponse(user) {
  const queueEntries = Array.isArray(user?.playbackQueue) ? user.playbackQueue : [];
  if (queueEntries.length === 0) {
    return { queue: [], total: 0 };
  }

  const mediaIds = queueEntries
    .map((entry) => entry.mediaId)
    .filter(Boolean)
    .map((mediaId) => mediaId.toString());

  const mediaDocs = await Media.find({ _id: { $in: mediaIds } })
    .select('title artist creatorDisplay coverArt duration uuid slug _id tags contentForm sources rightsStatus rightsCleared')
    .lean();

  const mediaLookup = new Map(mediaDocs.map((media) => [media._id.toString(), media]));

  const queue = queueEntries
    .map((entry, index) => {
      const media = mediaLookup.get(entry.mediaId?.toString());
      if (!media) return null;

      const playability = enrichMediaWithPlayability(media, { authenticated: true });
      return {
        index,
        addedAt: entry.addedAt,
        sourceType: entry.sourceType || 'unknown',
        note: entry.note || '',
        mediaId: media._id.toString(),
        mediaUuid: media.uuid || media._id.toString(),
        slug: media.slug || null,
        title: media.title || 'Unknown Title',
        artist: formatMediaArtist(media),
        coverArt: media.coverArt || null,
        duration: media.duration || null,
        tags: media.tags || [],
        contentForm: media.contentForm || [],
        sources: playability.sources || {},
        rightsStatus: media.rightsStatus,
        rightsCleared: media.rightsCleared,
        ...playability,
      };
    })
    .filter(Boolean);

  return { queue, total: queue.length };
}

// @route   POST /api/users/me/welcome-credit/claim
// @desc    Claim promotional welcome credit after an invite code is attached and promo terms are accepted
// @access  Private
router.post('/me/welcome-credit/claim', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { claimWelcomeCredit, withWelcomeCreditOffer } = require('../utils/betaCreditHelper');
    const acceptedPromoTerms = Boolean(req.body?.acceptedPromoTerms);
    const result = await claimWelcomeCredit(user, { acceptedPromoTerms });

    if (!result.ok) {
      return res.status(result.status || 400).json({
        error: result.message || 'Unable to claim welcome credit',
        code: result.code,
        welcomeCreditOffer: withWelcomeCreditOffer(user).welcomeCreditOffer,
      });
    }

    return res.json({
      message: result.alreadyClaimed
        ? 'Welcome credit already claimed'
        : 'Welcome credit claimed',
      alreadyClaimed: Boolean(result.alreadyClaimed),
      amountPence: result.amountPence || 0,
      user: withWelcomeCreditOffer(result.user),
    });
  } catch (error) {
    console.error('Error claiming welcome credit:', error);
    return res.status(500).json({ error: 'Failed to claim welcome credit' });
  }
});

// Get user's tune library (authenticated user - /me)
// @route   GET /api/users/me/tune-library
// @desc    Get the authenticated user's tune library
// @access  Private
router.get('/me/tune-library', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('_id uuid username profilePic role');
    if (!user) return res.status(404).json({ error: 'User not found' });
    const result = await fetchTuneLibraryForUser(user, {
      authenticated: true,
      viewerUserId: req.user._id,
    });
    res.json(result);
  } catch (error) {
    console.error('Error fetching tune library:', error);
    res.status(500).json({ error: 'Error fetching tune library', details: error.message });
  }
});

// @route   GET /api/users/me/home-queue
// @desc    Unheard / heard / tipped music for the home listen queue
router.get('/me/home-queue', authMiddleware, async (req, res) => {
  try {
    const { getHomeListenQueue } = require('../services/homeListenQueueService');
    const result = await getHomeListenQueue(req.user._id);
    res.json(result);
  } catch (error) {
    console.error('Error fetching home listen queue:', error);
    res.status(500).json({ error: 'Error fetching home listen queue', details: error.message });
  }
});

// @route   POST /api/users/me/tip-raise/preview
// @desc    Price bringing the caller's tips up to a target. Writes nothing.
router.post('/me/tip-raise/preview', authMiddleware, async (req, res) => {
  try {
    const tipRaiseService = require('../services/tipRaiseService');
    const preview = await tipRaiseService.previewTipRaise(req.user._id, req.body || {});
    res.json(preview);
  } catch (error) {
    const { sendPolicyError } = require('../utils/welcomeCreditPolicy');
    if (sendPolicyError(res, error)) return;
    console.error('Tip raise preview failed:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to preview tip raise' });
  }
});

// @route   POST /api/users/me/tip-raise/confirm
// @desc    Place one gap tip per tune below the target, when the balance covers the set.
router.post('/me/tip-raise/confirm', authMiddleware, async (req, res) => {
  try {
    const tipRaiseService = require('../services/tipRaiseService');
    const result = await tipRaiseService.confirmTipRaise(req.user._id, req.body || {});
    res.json(result);
  } catch (error) {
    const { sendPolicyError } = require('../utils/welcomeCreditPolicy');
    if (sendPolicyError(res, error)) return;
    console.error('Tip raise confirm failed:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to raise tips' });
  }
});

/**
 * @route   GET /api/users/me/blocked
 * @desc    List users the authenticated account has blocked
 * @access  Private
 */
router.get('/me/blocked', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('blockedUsers')
      .populate('blockedUsers', 'uuid username profilePic');
    if (!user) return res.status(404).json({ error: 'User not found' });

    const blocked = (user.blockedUsers || [])
      .filter((entry) => entry && (entry._id || entry.uuid))
      .map((entry) => ({
        id: entry.uuid || String(entry._id),
        uuid: entry.uuid,
        _id: entry._id,
        username: entry.username,
        profilePic: entry.profilePic,
      }));

    return res.json({ blocked });
  } catch (error) {
    console.error('Error listing blocked users:', error);
    return res.status(500).json({ error: 'Failed to list blocked users' });
  }
});

/**
 * Strip sign-in identity from an account. Tips, wallet ledger rows, and artist
 * escrow stay on the record so money already owed can still be paid.
 */
function applyAccountDeletion(user, username) {
  user.appleId = undefined;
  user.googleId = undefined;
  user.facebookId = undefined;
  user.soundcloudId = undefined;
  user.instagramId = undefined;
  user.spotifyId = undefined;
  user.googleAccessToken = undefined;
  user.googleRefreshToken = undefined;
  user.facebookAccessToken = undefined;
  user.soundcloudAccessToken = undefined;
  user.soundcloudRefreshToken = undefined;
  user.soundcloudUsername = undefined;
  user.instagramAccessToken = undefined;
  user.instagramUsername = undefined;
  user.spotifyAccessToken = undefined;
  user.spotifyRefreshToken = undefined;

  // Production unique indexes on email / personalInviteCode are not sparse,
  // so unsetting them collides with other users that lack a value.
  user.email = `${username}_${user._id}@deleted.tuneable.invalid`;
  user.password = undefined;
  user.cellPhone = undefined;
  user.givenName = '';
  user.familyName = '';
  user.profilePic =
    'https://uploads.tuneable.stream/profile-pictures/default-profile.png';
  user.username = username;
  user.personalInviteCode = `DELETED_${user._id}`;
  if (Array.isArray(user.personalInviteCodes)) {
    user.personalInviteCodes.forEach((ic) => {
      ic.isActive = false;
    });
  }

  user.set('socialMedia', undefined);
  user.set('homeLocation', undefined);
  user.set('secondaryLocation', undefined);
  if (user.preferences) {
    user.preferences.favoriteTags = [];
  }
  if (user.creatorProfile) {
    user.creatorProfile.artistName = undefined;
    user.creatorProfile.bio = '';
    user.creatorProfile.website = undefined;
    user.creatorProfile.management = undefined;
    user.markModified('creatorProfile');
  }

  user.pushDevices = [];
  user.role = ['user'];
  user.isActive = false;
  user.deletedAt = new Date();
  user.balance = 0;
  user.welcomeCreditRemainingPence = 0;
  user.emailVerified = false;
  user.emailVerificationToken = undefined;
  user.passwordResetToken = undefined;
  user.unsubscribeToken = undefined;
  user.oauthVerified = {
    apple: false,
    google: false,
    facebook: false,
    instagram: false,
    soundcloud: false,
    spotify: false,
  };
}

/**
 * @route   DELETE /api/users/me
 * @desc    Permanently deactivate and anonymize the authenticated account (App Store / GDPR)
 * @access  Private
 */
router.delete('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.deletedAt || !user.isActive) {
      return res.json({ message: 'Account already deleted' });
    }

    const idSuffix = String(user._id).slice(-8);
    applyAccountDeletion(user, `deleted_${idSuffix}`);

    await revokeAllAuthSessions(user._id);
    await user.save();

    console.log(`🗑️ Account deleted/anonymized: ${anonymizedUsername}`);
    return res.json({
      message: 'Account deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting account:', error);
    // Username collision on anonymized name is extremely unlikely; retry once
    if (error?.code === 11000) {
      try {
        const user = await User.findById(req.user._id);
        if (user) {
          applyAccountDeletion(user, `deleted_${Date.now().toString(36)}`);
          await revokeAllAuthSessions(user._id);
          await user.save();
          return res.json({ message: 'Account deleted successfully' });
        }
      } catch (retryErr) {
        console.error('Account delete retry failed:', retryErr);
      }
    }
    return res.status(500).json({ error: 'Failed to delete account' });
  }
});

// Get authenticated user's playback queue
router.get('/me/queue', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('playbackQueue');
    if (!user) return res.status(404).json({ error: 'User not found' });
    const result = await buildPlaybackQueueResponse(user);
    res.json(result);
  } catch (error) {
    console.error('Error fetching playback queue:', error);
    res.status(500).json({ error: 'Error fetching playback queue', details: error.message });
  }
});

// Add media to authenticated user's playback queue
router.post('/me/queue', authMiddleware, async (req, res) => {
  try {
    const { mediaId, sourceType = 'unknown', note = '', position = 'end' } = req.body || {};
    const media = await resolveMediaByIdentifier(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!Array.isArray(user.playbackQueue)) {
      user.playbackQueue = [];
    }

    const placeAtStart = position === 'start';
    const existingIndex = user.playbackQueue.findIndex(
      (entry) => entry.mediaId?.toString() === media._id.toString()
    );

    if (existingIndex >= 0) {
      user.playbackQueue.splice(existingIndex, 1);
    }

    const entry = {
      mediaId: media._id,
      addedAt: new Date(),
      sourceType,
      note,
    };
    if (placeAtStart) {
      user.playbackQueue.unshift(entry);
    } else {
      user.playbackQueue.push(entry);
    }

    await user.save();
    const result = await buildPlaybackQueueResponse(user);
    let message = 'Media added to queue';
    if (existingIndex >= 0) {
      message = placeAtStart ? 'Media moved to the front of your queue' : 'Media moved to end of queue';
    } else if (placeAtStart) {
      message = 'Media added to the front of your queue';
    }
    res.status(existingIndex >= 0 ? 200 : 201).json({
      success: true,
      message,
      ...result,
    });
  } catch (error) {
    console.error('Error adding media to playback queue:', error);
    res.status(500).json({ error: 'Error adding media to playback queue', details: error.message });
  }
});

// Reorder authenticated user's playback queue
router.post('/me/queue/reorder', authMiddleware, async (req, res) => {
  try {
    const { mediaIds } = req.body || {};
    if (!Array.isArray(mediaIds) || mediaIds.length === 0) {
      return res.status(400).json({ error: 'mediaIds must be a non-empty array' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const currentQueue = Array.isArray(user.playbackQueue) ? user.playbackQueue : [];
    const normalizedIncoming = mediaIds.map((id) => String(id));
    const existingEntries = new Map(
      currentQueue.map((entry) => [entry.mediaId?.toString(), entry.toObject ? entry.toObject() : entry])
    );

    if (normalizedIncoming.length !== currentQueue.length) {
      return res.status(400).json({ error: 'mediaIds length must match current queue length' });
    }

    const allKnown = normalizedIncoming.every((id) => existingEntries.has(id));
    const noDuplicates = new Set(normalizedIncoming).size === normalizedIncoming.length;
    if (!allKnown || !noDuplicates) {
      return res.status(400).json({ error: 'mediaIds must contain each queued media exactly once' });
    }

    user.playbackQueue = normalizedIncoming.map((id) => {
      const existing = existingEntries.get(id);
      return {
        mediaId: existing.mediaId,
        addedAt: existing.addedAt || new Date(),
        sourceType: existing.sourceType || 'unknown',
        note: existing.note || '',
      };
    });

    await user.save();
    const result = await buildPlaybackQueueResponse(user);
    res.json({ success: true, message: 'Queue reordered', ...result });
  } catch (error) {
    console.error('Error reordering playback queue:', error);
    res.status(500).json({ error: 'Error reordering playback queue', details: error.message });
  }
});

// Remove media from authenticated user's playback queue
router.delete('/me/queue/:mediaId', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const resolvedMedia = await resolveMediaByIdentifier(mediaId);
    const resolvedId = resolvedMedia?._id?.toString();

    user.playbackQueue = (user.playbackQueue || []).filter((entry) => {
      const entryId = entry.mediaId?.toString();
      return entryId !== mediaId && entryId !== resolvedId;
    });

    await user.save();
    const result = await buildPlaybackQueueResponse(user);
    res.json({ success: true, message: 'Media removed from queue', ...result });
  } catch (error) {
    console.error('Error removing media from playback queue:', error);
    res.status(500).json({ error: 'Error removing media from playback queue', details: error.message });
  }
});

// Clear authenticated user's playback queue
router.delete('/me/queue', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    user.playbackQueue = [];
    await user.save();
    res.json({ success: true, message: 'Queue cleared', queue: [], total: 0 });
  } catch (error) {
    console.error('Error clearing playback queue:', error);
    res.status(500).json({ error: 'Error clearing playback queue', details: error.message });
  }
});

// Track a listening history session (and count a qualified play once per session)
router.post('/me/listening-history/track', authMiddleware, async (req, res) => {
  try {
    const { history, playCounted } = await trackListeningSession({
      userId: req.user._id,
      ...(req.body || {}),
    });

    res.json({ success: true, history, playCounted });
  } catch (error) {
    if (error instanceof ListeningHistoryError) {
      const body = { error: error.message };
      if (error.code) body.code = error.code;
      if (error.solvency) body.solvency = error.solvency;
      return res.status(error.status).json(body);
    }
    console.error('Error tracking listening history:', error);
    res.status(500).json({ error: 'Error tracking listening history', details: error.message });
  }
});

// Active tips divided by qualified plays, next to the platform average.
router.get('/me/support-per-play', authMiddleware, async (req, res) => {
  try {
    const [report, solvency] = await Promise.all([
      getSupportPerPlayReport(req.user._id),
      getSolvencyReport(req.user._id),
    ]);
    res.json({ ...report, solvency });
  } catch (error) {
    console.error('Error fetching support per play:', error);
    res.status(500).json({ error: 'Error fetching support per play' });
  }
});

// Platform solvency + optional play-access decision for a media id.
router.get('/me/solvency', authMiddleware, async (req, res) => {
  try {
    const mediaId = req.query.mediaId || req.query.media || null;
    if (!mediaId) {
      const report = await getSolvencyReport(req.user._id);
      return res.json(report);
    }
    const media = await resolveMediaByIdentifier(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const report = await evaluatePlayAccess(req.user._id, media);
    res.json(report);
  } catch (error) {
    console.error('Error fetching solvency:', error);
    res.status(500).json({ error: 'Error fetching solvency' });
  }
});

// Get authenticated user's listening history
router.get('/me/listening-history', authMiddleware, async (req, res) => {
  try {
    const { status, sourceType, page = 1, limit = 50 } = req.query;

    const query = { userId: req.user._id };
    if (status) query.status = status;
    if (sourceType) query.sourceType = sourceType;
    if (req.query.countedAsPlay === 'true' || req.query.countedAsPlay === '1') {
      query.countedAsPlay = true;
    }

    const pageNumber = Math.max(1, parseInt(page, 10) || 1);
    const limitNumber = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNumber - 1) * limitNumber;

    const total = await ListeningHistory.countDocuments(query);
    const items = await ListeningHistory.find(query)
      .populate('mediaId', 'title artist creatorDisplay coverArt duration uuid slug _id tags contentForm')
      .sort({ lastPlayedAt: -1 })
      .skip(skip)
      .limit(limitNumber)
      .lean();

    const history = items.map((entry) => {
      const media = entry.mediaId && typeof entry.mediaId === 'object' ? entry.mediaId : null;
      return {
        _id: entry._id,
        uuid: entry.uuid,
        sessionId: entry.sessionId,
        sourceType: entry.sourceType,
        startedAt: entry.startedAt,
        lastPlayedAt: entry.lastPlayedAt,
        completedAt: entry.completedAt,
        lastPositionSeconds: entry.lastPositionSeconds || 0,
        listenDurationSeconds: entry.listenDurationSeconds || 0,
        completionPercent: entry.completionPercent || 0,
        countedAsPlay: Boolean(entry.countedAsPlay),
        qualifiedAt: entry.qualifiedAt || null,
        client: entry.client || 'web',
        status: entry.status,
        media: media ? {
          _id: media._id,
          uuid: media.uuid,
          slug: media.slug || null,
          title: media.title,
          artist: formatMediaArtist(media),
          coverArt: media.coverArt,
          duration: media.duration,
          tags: media.tags || [],
          contentForm: media.contentForm || [],
        } : {
          _id: entry.mediaId,
          uuid: null,
          title: entry.mediaTitle,
          artist: entry.mediaArtist,
          coverArt: entry.mediaCoverArt,
          duration: entry.mediaDuration,
          tags: [],
          contentForm: [],
        },
      };
    });

    res.json({
      history,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error('Error fetching listening history:', error);
    res.status(500).json({ error: 'Error fetching listening history', details: error.message });
  }
});

// Check whether the authenticated user has Spotify connected
router.get('/me/spotify-status', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('spotifyId email role').lean();
    const spotifyImportAccess = require('../services/spotifyImportAccess');
    const access = await spotifyImportAccess.getSpotifyImportAccess(user || req.user);
    res.json({
      connected: access.connected,
      oauthAvailable: access.oauthAvailable,
      publicImport: access.publicImport,
      request: access.request,
    });
  } catch (error) {
    console.error('Error checking Spotify status:', error);
    res.status(500).json({ error: 'Failed to check Spotify status' });
  }
});

// Fetch the authenticated user's Spotify liked tracks as addable Tuneable results
router.get('/me/spotify-liked-tracks', authMiddleware, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const user = await User.findById(req.user._id).select('spotifyAccessToken spotifyId');

    if (!user?.spotifyAccessToken) {
      return res.status(400).json({ error: 'Spotify not connected. Please connect your Spotify account first.' });
    }

    const savedTracks = await spotifyService.getSavedTracks(user.spotifyAccessToken, limit);
    const tracks = savedTracks.map(spotifyService.convertSavedTrackToTuneableFormat);

    res.json({
      source: 'spotify',
      tracks,
      total: tracks.length,
    });
  } catch (error) {
    if (error.response?.status === 401) {
      return res.status(400).json({
        error: 'Spotify token expired. Please reconnect Spotify.',
        code: 'PROVIDER_REAUTH_REQUIRED',
      });
    }
    console.error('Error fetching Spotify liked tracks:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch Spotify liked tracks' });
  }
});

// @route   GET /api/users/me/import/spotify/preview
// @desc    Preview Spotify likes import with catalog match + cost estimate
// @access  Private
router.get('/me/import/spotify/preview', authMiddleware, async (req, res) => {
  try {
    const limit = req.query.limit;
    const libraryImportService = require('../services/libraryImportService');
    const preview = await libraryImportService.previewSpotifyImport(req.user._id, limit);
    res.json(preview);
  } catch (error) {
    const status = error.status || 500;
    if (error.response?.status === 401) {
      return res.status(400).json({
        error: 'Spotify token expired. Please reconnect Spotify.',
        code: 'PROVIDER_REAUTH_REQUIRED',
      });
    }
    console.error('Spotify import preview error:', error);
    res.status(status).json({
      error: error.message || 'Failed to preview import',
      details: error.details,
    });
  }
});

// @route   POST /api/users/me/import/spotify/preview/start
// @desc    Start async Spotify likes preview (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/spotify/preview/start', authMiddleware, async (req, res) => {
  try {
    const limit = req.body?.limit ?? req.query.limit;
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'spotify', { limit });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('Spotify import preview start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start preview' });
  }
});

// @route   POST /api/users/me/import/spotify/execute
// @desc    Batch tip + import selected Spotify likes
// @access  Private
router.post('/me/import/spotify/execute', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportService = require('../services/libraryImportService');
    const results = await libraryImportService.executeSpotifyImport(req.user._id, { items, defaultTip });
    res.json({
      success: true,
      ...results,
      totalSpent: results.totalSpentPence / 100,
      updatedBalance: results.updatedBalance / 100,
    });
  } catch (error) {
    const status = error.status || 500;
    console.error('Spotify import execute error:', error);
    res.status(status).json({
      error: error.message || 'Failed to execute import',
      details: error.details,
    });
  }
});

// @route   POST /api/users/me/import/spotify/execute/start
// @desc    Start async Spotify import/tip job (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/spotify/execute/start', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startExecuteJob(req.user._id, 'spotify', { items, defaultTip });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('Spotify import execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start import' });
  }
});

// Check whether the authenticated user has SoundCloud connected
router.get('/me/soundcloud-status', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('soundcloudId').lean();
    res.json({ connected: !!user?.soundcloudId });
  } catch (error) {
    console.error('Error checking SoundCloud status:', error);
    res.status(500).json({ error: 'Failed to check SoundCloud status' });
  }
});

// YouTube likes import OAuth — paused (Google unverified-app warning)
router.get('/me/youtube-status', authMiddleware, async (req, res) => {
  res.json({ connected: false, likesImport: false, playlistImport: true });
});

// How many library tunes came from each likes-import source
router.get('/me/import-stats', authMiddleware, async (req, res) => {
  try {
    const Bid = require('../models/Bid');
    const Media = require('../models/Media');
    const user = await User.findById(req.user._id)
      .select('spotifyId soundcloudId email role')
      .lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const mediaIds = await Bid.distinct('mediaId', {
      userId: req.user._id,
      status: 'active',
    });

    const countFor = (importSource, sourceKey) => {
      if (!mediaIds.length) return Promise.resolve(0);
      const sources = Array.isArray(importSource) ? importSource : [importSource];
      return Media.countDocuments({
        _id: { $in: mediaIds },
        $or: [
          { importSource: { $in: sources } },
          { [`sources.${sourceKey}`]: { $exists: true, $nin: [null, ''] } },
        ],
      });
    };

    const spotifyImportAccess = require('../services/spotifyImportAccess');
    const [spotifyImported, soundcloudImported, youtubeImported, deezerImported, spotifyAccess] = await Promise.all([
      countFor('spotify_likes', 'spotify'),
      countFor('soundcloud_likes', 'soundcloud'),
      countFor(['youtube_playlist', 'youtube_video', 'youtube_likes'], 'youtube'),
      countFor(['deezer_playlist', 'deezer_likes'], 'deezer'),
      spotifyImportAccess.getSpotifyImportAccess(user),
    ]);

    res.json({
      spotify: {
        connected: Boolean(user.spotifyId),
        imported: spotifyImported,
        oauthAvailable: spotifyAccess.oauthAvailable,
        publicImport: spotifyAccess.publicImport,
        request: spotifyAccess.request,
      },
      soundcloud: {
        connected: Boolean(user.soundcloudId),
        imported: soundcloudImported,
      },
      youtube: {
        connected: false,
        imported: youtubeImported,
        playlistImport: true,
        likesImport: false,
      },
      deezer: {
        connected: false,
        imported: deezerImported,
        playlistImport: true,
      },
    });
  } catch (error) {
    console.error('Error fetching import stats:', error);
    res.status(500).json({ error: 'Failed to fetch import stats' });
  }
});

// @route   GET /api/users/me/import/soundcloud/preview
// @desc    Preview SoundCloud likes import with catalog match + cost estimate
// @access  Private
router.get('/me/import/soundcloud/preview', authMiddleware, async (req, res) => {
  try {
    const limit = req.query.limit;
    const crossRefMode = req.query.crossRefMode || 'spotify_only';
    const libraryImportService = require('../services/libraryImportService');
    const preview = await libraryImportService.previewSoundCloudImport(req.user._id, limit, {
      crossRefMode,
    });
    res.json(preview);
  } catch (error) {
    const status = error.status || (error.response?.status === 401 ? 400 : 500);
    if (error.code === 'PROVIDER_REAUTH_REQUIRED' || error.response?.status === 401) {
      return res.status(400).json({
        error: error.message || 'SoundCloud token expired. Please reconnect SoundCloud.',
        code: 'PROVIDER_REAUTH_REQUIRED',
      });
    }
    console.error('SoundCloud import preview error:', error);
    res.status(status).json({
      error: error.message || 'Failed to preview import',
      details: error.details,
    });
  }
});

// @route   POST /api/users/me/import/soundcloud/preview/start
// @desc    Start async SoundCloud likes preview (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/soundcloud/preview/start', authMiddleware, async (req, res) => {
  try {
    const limit = req.body?.limit ?? req.query.limit;
    const crossRefMode = req.body?.crossRefMode || 'spotify_only';
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'soundcloud', {
      limit,
      crossRefMode,
    });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('SoundCloud import preview start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start preview' });
  }
});

// @route   POST /api/users/me/import/soundcloud/execute
// @desc    Batch tip + import selected SoundCloud likes
// @access  Private
router.post('/me/import/soundcloud/execute', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportService = require('../services/libraryImportService');
    const results = await libraryImportService.executeSoundCloudImport(req.user._id, { items, defaultTip });
    res.json({
      success: true,
      ...results,
      totalSpent: results.totalSpentPence / 100,
      updatedBalance: results.updatedBalance / 100,
    });
  } catch (error) {
    const status = error.status || 500;
    console.error('SoundCloud import execute error:', error);
    res.status(status).json({
      error: error.message || 'Failed to execute import',
      details: error.details,
    });
  }
});

// @route   POST /api/users/me/import/soundcloud/execute/start
// @desc    Start async SoundCloud import/tip job (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/soundcloud/execute/start', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startExecuteJob(req.user._id, 'soundcloud', { items, defaultTip });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('SoundCloud import execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start import' });
  }
});

// @route   GET /api/users/me/import/spotify/request
// @desc    Current user's Spotify import-access request
// @access  Private
router.get('/me/import/spotify/request', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('spotifyId email role').lean();
    const spotifyImportAccess = require('../services/spotifyImportAccess');
    const access = await spotifyImportAccess.getSpotifyImportAccess(user || req.user);
    res.json(access);
  } catch (error) {
    console.error('Spotify import request status error:', error);
    res.status(500).json({ error: error.message || 'Failed to load Spotify import request' });
  }
});

// @route   POST /api/users/me/import/spotify/request
// @desc    Request Spotify import access (development-mode allowlist waitlist)
// @access  Private
router.post('/me/import/spotify/request', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('spotifyId email role username');
    if (!user) return res.status(404).json({ error: 'User not found' });

    const spotifyAccount = String(req.body?.spotifyAccount || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    if (!spotifyAccount) {
      return res.status(400).json({
        error: 'Spotify account email is required (from spotify.com/account/overview).',
      });
    }

    const existing = await SpotifyImportRequest.findOne({ userId: user._id }).sort({ createdAt: -1 });
    if (existing?.status === 'pending') {
      return res.status(200).json({
        message: 'You already have a pending Spotify import request.',
        request: {
          id: existing._id,
          status: existing.status,
          spotifyAccount: existing.spotifyAccount,
          createdAt: existing.createdAt,
        },
      });
    }
    if (existing?.status === 'allowlisted') {
      return res.status(200).json({
        message: 'You are already on the Spotify import allowlist — connect Spotify to import.',
        request: {
          id: existing._id,
          status: existing.status,
          spotifyAccount: existing.spotifyAccount,
        },
      });
    }

    const created = await SpotifyImportRequest.create({
      userId: user._id,
      email: user.email,
      spotifyAccount,
      note,
    });

    res.status(201).json({
      message: 'Request submitted. We will add your Spotify account to the tester list and you can connect after that.',
      request: {
        id: created._id,
        status: created.status,
        spotifyAccount: created.spotifyAccount,
        createdAt: created.createdAt,
      },
    });
  } catch (error) {
    console.error('Spotify import request error:', error);
    res.status(500).json({ error: error.message || 'Failed to submit Spotify import request' });
  }
});

// @route   POST /api/users/me/import/youtube/preview/start
// @desc    Start async YouTube public playlist or single-video preview (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/youtube/preview/start', authMiddleware, async (req, res) => {
  try {
    const mode = req.body?.mode === 'likes' || req.query?.mode === 'likes' ? 'likes' : 'playlist';
    if (mode === 'likes') {
      const { youtubeLikesImportDisabledError } = require('../services/youtubePlaylistService');
      const err = youtubeLikesImportDisabledError();
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    const playlistUrl = req.body?.playlistUrl || req.body?.url || req.query.playlistUrl;
    const limit = req.body?.limit ?? req.query.limit;
    if (!playlistUrl) {
      return res.status(400).json({ error: 'Paste a YouTube playlist or video URL' });
    }
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'youtube', {
      playlistUrl,
      limit,
      mode,
    });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('YouTube import preview start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start YouTube scan' });
  }
});

// @route   POST /api/users/me/import/youtube/execute/start
// @desc    Start async YouTube playlist import/tip job
// @access  Private
router.post('/me/import/youtube/execute/start', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startExecuteJob(req.user._id, 'youtube', { items, defaultTip });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('YouTube import execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start YouTube import' });
  }
});

// @route   POST /api/users/me/import/deezer/preview/start
// @desc    Start async Deezer public playlist / profile favourites preview (poll GET /me/import/jobs/:jobId)
// @access  Private
router.post('/me/import/deezer/preview/start', authMiddleware, async (req, res) => {
  try {
    const url = req.body?.url || req.body?.playlistUrl || req.query.url;
    const limit = req.body?.limit ?? req.query.limit;
    if (!url) {
      return res.status(400).json({ error: 'url is required' });
    }
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'deezer', {
      playlistUrl: url,
      limit,
    });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('Deezer import preview start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start Deezer scan' });
  }
});

// @route   POST /api/users/me/import/deezer/execute/start
// @desc    Start async Deezer import/tip job
// @access  Private
router.post('/me/import/deezer/execute/start', authMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startExecuteJob(req.user._id, 'deezer', { items, defaultTip });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('Deezer import execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start Deezer import' });
  }
});

// @route   POST /api/users/me/import/youtube/rematch
// @desc    Admin: re-run MusicBrainz after correcting artist/title
// @access  Private (admin)
router.post('/me/import/youtube/rematch', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const libraryImportService = require('../services/libraryImportService');
    const result = await libraryImportService.rematchYouTubeImportItem(req.user._id, req.body || {});
    res.json(result);
  } catch (error) {
    console.error('YouTube import rematch error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to rematch YouTube track' });
  }
});

function parseRekordboxPlaylistsField(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed.map((s) => String(s).trim()).filter(Boolean);
  } catch {
    // comma-separated fallback
  }
  return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
}

// @route   POST /api/users/me/import/rekordbox/playlists
// @desc    Parse Rekordbox XML and list playlists (admin catalog import)
// @access  Private (admin)
router.post(
  '/me/import/rekordbox/playlists',
  authMiddleware,
  adminMiddleware,
  rekordboxXmlUpload.single('libraryXmlFile'),
  async (req, res) => {
    try {
      if (!req.file?.buffer?.length) {
        return res.status(400).json({ error: 'libraryXmlFile is required' });
      }
      const libraryImportService = require('../services/libraryImportService');
      const result = await libraryImportService.listRekordboxPlaylists(req.file.buffer.toString('utf8'));
      res.json(result);
    } catch (error) {
      console.error('Rekordbox playlist parse error:', error);
      res.status(error.status || 400).json({ error: error.message || 'Failed to parse Rekordbox XML' });
    }
  }
);

// @route   POST /api/users/me/import/rekordbox/preview/start
// @desc    Start async Rekordbox catalog preview (poll GET /me/import/jobs/:jobId)
// @access  Private (admin)
router.post(
  '/me/import/rekordbox/preview/start',
  authMiddleware,
  adminMiddleware,
  rekordboxXmlUpload.single('libraryXmlFile'),
  async (req, res) => {
    try {
      if (!req.file?.buffer?.length) {
        return res.status(400).json({ error: 'libraryXmlFile is required' });
      }
      const playlists = parseRekordboxPlaylistsField(req.body?.playlists);
      const libraryImportJobService = require('../services/libraryImportJobService');
      const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'rekordbox', {
        xmlContent: req.file.buffer.toString('utf8'),
        playlists,
      });
      res.status(202).json({ jobId, status: 'queued' });
    } catch (error) {
      console.error('Rekordbox import preview start error:', error);
      res.status(error.status || 500).json({ error: error.message || 'Failed to start Rekordbox preview' });
    }
  }
);

// @route   POST /api/users/me/import/rekordbox/execute/start
// @desc    Start async Rekordbox catalog import/tip (poll GET /me/import/jobs/:jobId)
// @access  Private (admin)
router.post('/me/import/rekordbox/execute/start', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { items, defaultTip } = req.body || {};
    const libraryImportJobService = require('../services/libraryImportJobService');
    const { jobId } = libraryImportJobService.startExecuteJob(req.user._id, 'rekordbox', { items, defaultTip });
    res.status(202).json({ jobId, status: 'queued' });
  } catch (error) {
    console.error('Rekordbox import execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start Rekordbox import' });
  }
});

// @route   POST /api/users/me/import/rekordbox/ingest/preview/start
// @desc    Preview Rekordbox playlist MP3 ingest (local files → catalog attach/create)
// @access  Private (admin)
router.post(
  '/me/import/rekordbox/ingest/preview/start',
  authMiddleware,
  adminMiddleware,
  rekordboxXmlUpload.single('libraryXmlFile'),
  async (req, res) => {
    try {
      if (!req.file?.buffer?.length) {
        return res.status(400).json({ error: 'libraryXmlFile is required' });
      }
      const playlists = parseRekordboxPlaylistsField(req.body?.playlists);
      if (!playlists.length) {
        return res.status(400).json({ error: 'Select at least one Rekordbox playlist' });
      }
      const minBitrate = req.body?.minBitrate ? parseInt(req.body.minBitrate, 10) : 0;
      const createUnmatched = req.body?.createUnmatched !== 'false' && req.body?.createUnmatched !== false;
      const limit = req.body?.limit ? parseInt(req.body.limit, 10) : null;
      const musicRoot = typeof req.body?.musicRoot === 'string' ? req.body.musicRoot.trim() : '';
      const libraryImportJobService = require('../services/libraryImportJobService');
      const { jobId } = libraryImportJobService.startPreviewJob(req.user._id, 'rekordbox_ingest', {
        xmlContent: req.file.buffer.toString('utf8'),
        playlists,
        minBitrate: Number.isFinite(minBitrate) ? minBitrate : 0,
        createUnmatched,
        limit: Number.isFinite(limit) && limit > 0 ? limit : null,
        musicRoot: musicRoot || null,
      });
      res.status(202).json({ jobId, status: 'queued' });
    } catch (error) {
      console.error('Rekordbox ingest preview start error:', error);
      res.status(error.status || 500).json({ error: error.message || 'Failed to start Rekordbox ingest preview' });
    }
  }
);

// @route   POST /api/users/me/import/rekordbox/ingest/execute/start
// @desc    Execute Rekordbox playlist MP3 ingest (uploads local files to R2)
// @access  Private (admin)
router.post('/me/import/rekordbox/ingest/execute/start', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { items, createParties = true, partyLocation } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'No tracks selected to ingest' });
    }
    const libraryImportJobService = require('../services/libraryImportJobService');
    const started = libraryImportJobService.startExecuteJob(req.user._id, 'rekordbox_ingest', {
      items,
      createParties: createParties !== false,
      partyLocation: partyLocation || 'Library Import',
    });
    res.status(202).json({ jobId: started.jobId, status: started.alreadyRunning ? 'running' : 'queued' });
  } catch (error) {
    console.error('Rekordbox ingest execute start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start Rekordbox ingest' });
  }
});

// @route   POST /api/users/me/import/rekordbox/ingest/file
// @desc    Ingest one Rekordbox playlist track from an uploaded MP3
// @access  Private (admin)
router.post(
  '/me/import/rekordbox/ingest/file',
  authMiddleware,
  adminMiddleware,
  rekordboxMp3Upload.single('audioFile'),
  async (req, res) => {
    try {
      if (!req.file?.buffer?.length) {
        return res.status(400).json({ error: 'audioFile is required' });
      }
      let item = req.body?.item;
      if (typeof item === 'string') {
        try {
          item = JSON.parse(item);
        } catch {
          return res.status(400).json({ error: 'item must be JSON' });
        }
      }
      const createParties = req.body?.createParties !== 'false' && req.body?.createParties !== false;
      const partyLocation = req.body?.partyLocation || 'Library Import';
      const rekordboxPlaylistIngestService = require('../services/rekordboxPlaylistIngestService');
      const result = await rekordboxPlaylistIngestService.ingestUploadedAudio(req.user._id, {
        item,
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        createParties,
        partyLocation,
      });
      res.json(result);
    } catch (error) {
      console.error('Rekordbox ingest file error:', error);
      res.status(error.status || 500).json({ error: error.message || 'Failed to ingest MP3' });
    }
  }
);

// @route   GET /api/users/me/import/jobs/:jobId
// @desc    Poll library import preview/execute job progress
// @access  Private
router.get('/me/import/jobs/:jobId', authMiddleware, async (req, res) => {
  try {
    const libraryImportJobService = require('../services/libraryImportJobService');
    const job = libraryImportJobService.getJobForUser(req.params.jobId, req.user._id);
    if (!job) {
      return res.status(404).json({ error: 'Import job not found or expired' });
    }
    res.json(job);
  } catch (error) {
    console.error('Import job poll error:', error);
    res.status(500).json({ error: 'Failed to get import job status' });
  }
});

// Get a user's tune library by userId (public - for viewing other users' profiles)
// @route   GET /api/users/:userId/tune-library
// @desc    Get a user's tune library (public profile data)
// @access  Public
router.get('/:userId/tune-library', optionalAuthMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findByIdentifier(userId, {
      select: '_id uuid username profilePic role',
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (req.user && (await isBlockedBetween(req.user._id, user._id))) {
      return res.json({ library: [], total: 0 });
    }
    const result = await fetchTuneLibraryForUser(user, {
      authenticated: Boolean(req.user),
      viewerUserId: req.user?._id || null,
    });
    res.json(result);
  } catch (error) {
    console.error('Error fetching tune library:', error);
    res.status(500).json({ error: 'Error fetching tune library', details: error.message });
  }
});

// Get user's tip history (all individual bids/tips)
// @route   GET /api/users/me/tip-history
// @desc    Get chronological list of all tips/bids for the authenticated user
// @access  Private
router.get('/me/tip-history', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const Bid = require('../models/Bid');
    const Media = require('../models/Media');
    const Party = require('../models/Party');
    
    // Query parameters for filtering and pagination
    const {
      partyId,
      mediaId,
      status,
      startDate,
      endDate,
      bidScope,
      page = 1,
      limit = 50,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;
    
    // Build query
    const query = {
      userId: user._id
    };
    
    // Filter by party
    if (partyId) {
      query.partyId = partyId;
    }
    
    // Filter by media
    if (mediaId) {
      query.mediaId = mediaId;
    }
    
    // Filter by status
    if (status) {
      query.status = status;
    }
    
    // Filter by bid scope
    if (bidScope) {
      query.bidScope = bidScope;
    }
    
    // Filter by date range
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        query.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        query.createdAt.$lte = new Date(endDate);
      }
    }
    
    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sort = {};
    sort[sortBy] = sortOrder === 'asc' ? 1 : -1;
    
    // Get total count for pagination
    const total = await Bid.countDocuments(query);
    
    // Fetch bids with populated media and party details
    const bids = await Bid.find(query)
      .populate('mediaId', 'title artist coverArt duration uuid _id tags contentForm')
      .populate('partyId', 'name partyCode uuid _id type')
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit))
      .lean();
    
    // Calculate summary statistics
    const allBids = await Bid.find({ userId: user._id }).lean();
    const totalTips = allBids.length;
    const totalAmount = allBids.reduce((sum, bid) => sum + (bid.amount || 0), 0);
    const averageTip = totalTips > 0 ? totalAmount / totalTips : 0;
    const activeTips = allBids.filter(bid => bid.status === 'active').length;
    const vetoedTips = allBids.filter(bid => bid.status === 'vetoed').length;
    const refundedTips = allBids.filter(bid => bid.status === 'refunded').length;
    const INSTANT_REMOVAL_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
    const now = Date.now();
    
    // Format response
    const formattedBids = bids.map(bid => {
      const media = bid.mediaId && typeof bid.mediaId === 'object' ? bid.mediaId : null;
      const party = bid.partyId && typeof bid.partyId === 'object' ? bid.partyId : null;
      const partyIdRaw = party?._id || bid.partyId || null;
      const createdAtMs = bid.createdAt ? new Date(bid.createdAt).getTime() : 0;
      const removeWindowExpiresAt = createdAtMs
        ? new Date(createdAtMs + INSTANT_REMOVAL_WINDOW_MS).toISOString()
        : null;
      const isActive = (bid.status || 'active') === 'active';
      const hasPendingRefundRequest = Boolean(bid.refundRequestedAt);
      const canRemoveInstantly = isActive
        && !hasPendingRefundRequest
        && createdAtMs > 0
        && (now - createdAtMs) <= INSTANT_REMOVAL_WINDOW_MS;
      const canRequestRefund = isActive
        && !hasPendingRefundRequest
        && createdAtMs > 0
        && (now - createdAtMs) > INSTANT_REMOVAL_WINDOW_MS;
      
      return {
      _id: bid._id,
      uuid: bid.uuid,
      amount: bid.amount, // In pence
      amountPounds: (bid.amount / 100).toFixed(2),
      status: bid.status || 'active',
      bidScope: bid.bidScope || 'party',
      isInitialBid: bid.isInitialBid || false,
      createdAt: bid.createdAt,
      updatedAt: bid.updatedAt,
      // Media details
      media: media ? {
        _id: media._id,
        uuid: media.uuid,
        title: media.title,
        artist: media.artist,
        coverArt: media.coverArt,
        duration: media.duration,
        tags: media.tags || [],
        contentForm: media.contentForm || [],
      } : null,
      // Party details
      partyId: partyIdRaw,
      party: party ? {
        _id: party._id,
        uuid: party.uuid,
        name: party.name,
        partyCode: party.partyCode,
        type: party.type
      } : null,
      // Denormalized fields (if available)
      mediaTitle: bid.mediaTitle,
      mediaArtist: bid.mediaArtist,
      mediaCoverArt: bid.mediaCoverArt,
      partyName: bid.partyName,
      partyType: bid.partyType,
      // Veto info (if applicable)
      vetoedBy: bid.vetoedBy,
      vetoedReason: bid.vetoedReason,
      vetoedAt: bid.vetoedAt,
      // Refund / remove-window info (for tip history undo UI)
      refundedAt: bid.refundedAt || null,
      refundReason: bid.refundReason || null,
      refundRequestedAt: bid.refundRequestedAt || null,
      refundRequestReason: bid.refundRequestReason || null,
      removeWindowExpiresAt,
      canRemoveInstantly,
      canRequestRefund,
      };
    });
    
    res.json({
      success: true,
      tips: formattedBids,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit))
      },
      stats: {
        totalTips,
        totalAmount, // In pence
        totalAmountPounds: (totalAmount / 100).toFixed(2),
        averageTip, // In pence
        averageTipPounds: (averageTip / 100).toFixed(2),
        activeTips,
        vetoedTips,
        refundedTips,
      }
    });
  } catch (error) {
    console.error('Error fetching tip history:', error);
    res.status(500).json({ 
      error: 'Error fetching tip history', 
      details: error.message 
    });
  }
});

// Champion title changes on a tune's global top 3
// @route   GET /api/users/me/champion-podium
// @desc    Earned and lost tune champion titles for the activity feed
// @access  Private
router.get('/me/champion-podium', authMiddleware, async (req, res) => {
  try {
    const { listForUser } = require('../services/championPodiumService');
    const page = await listForUser(req.user._id, req.query.limit, req.query.offset);
    res.json(page);
  } catch (error) {
    console.error('Error fetching champion podium events:', error);
    res.status(500).json({ error: 'Error fetching champion podium events' });
  }
});

// Get user's wallet transaction history
// @route   GET /api/users/me/wallet-history
// @desc    Get chronological list of all wallet transactions for the authenticated user
// @access  Private
router.get('/me/wallet-history', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const WalletTransaction = require('../models/WalletTransaction');
    
    // Query parameters for filtering and pagination
    const {
      type,
      status,
      paymentMethod,
      startDate,
      endDate,
      page = 1,
      limit = 50,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;
    
    // Build query
    const query = {
      userId: user._id
    };
    
    // Filter by type
    if (type) {
      query.type = type;
    }
    
    // Filter by status
    if (status) {
      query.status = status;
    }
    
    // Filter by payment method
    if (paymentMethod) {
      query.paymentMethod = paymentMethod;
    }
    
    // Filter by date range
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        query.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        query.createdAt.$lte = new Date(endDate);
      }
    }
    
    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sort = {};
    sort[sortBy] = sortOrder === 'asc' ? 1 : -1;
    
    // Get total count for pagination
    const total = await WalletTransaction.countDocuments(query);
    
    // Fetch transactions
    const transactions = await WalletTransaction.find(query)
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit))
      .lean();
    
    // Calculate summary statistics
    const { isCompletedBalanceCredit } = require('../utils/walletCredit');
    const allTransactions = await WalletTransaction.find({ userId: user._id }).lean();
    const totalTopUps = allTransactions
      .filter(isCompletedBalanceCredit)
      .reduce((sum, t) => sum + (t.amount || 0), 0);
    const totalTransactions = allTransactions.length;
    const totalRefunds = allTransactions
      .filter(t => t.type === 'refund' && t.status === 'completed')
      .reduce((sum, t) => sum + (t.amount || 0), 0);
    
    // Format response
    const formattedTransactions = transactions.map(tx => ({
      _id: tx._id,
      uuid: tx.uuid,
      amount: tx.amount, // In pence
      amountPounds: (tx.amount / 100).toFixed(2),
      type: tx.type,
      status: tx.status || 'completed',
      paymentMethod: tx.paymentMethod || 'stripe',
      balanceBefore: tx.balanceBefore,
      balanceBeforePounds: tx.balanceBefore ? (tx.balanceBefore / 100).toFixed(2) : null,
      balanceAfter: tx.balanceAfter,
      balanceAfterPounds: tx.balanceAfter ? (tx.balanceAfter / 100).toFixed(2) : null,
      description: tx.description,
      stripeSessionId: tx.stripeSessionId,
      stripePaymentIntentId: tx.stripePaymentIntentId,
      storeTransactionId: tx.storeTransactionId,
      storeProductId: tx.storeProductId,
      platform: tx.platform,
      metadata: tx.metadata || {},
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt
    }));
    
    res.json({
      success: true,
      transactions: formattedTransactions,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit))
      },
      stats: {
        totalTopUps, // In pence
        totalTopUpsPounds: (totalTopUps / 100).toFixed(2),
        totalRefunds, // In pence
        totalRefundsPounds: (totalRefunds / 100).toFixed(2),
        totalTransactions
      }
    });
  } catch (error) {
    console.error('Error fetching wallet history:', error);
    res.status(500).json({ 
      error: 'Error fetching wallet history', 
      details: error.message 
    });
  }
});

// Get creator stats (for creators/admins)
// @route   GET /api/users/me/creator-stats
// @desc    Get creator statistics (media count, labels owned, bid amounts, etc.)
// @access  Private (creator/admin only)
router.get('/me/creator-stats', authMiddleware, async (req, res) => {
  try {
    const Media = require('../models/Media');
    const Label = require('../models/Label');
    const Bid = require('../models/Bid');
    const User = require('../models/User');

    const userId = req.user._id;

    // Get media where user is owner
    // Note: Media schema doesn't have isActive field, so we don't filter by it
    const ownedMedia = await Media.find({
      'mediaOwners.userId': userId
    }).select('_id title globalMediaAggregate createdAt');

    // Get media where user is verified creator (across all creator roles)
    const creatorRoles = [
      'artist.userId', 'producer.userId', 'featuring.userId',
      'songwriter.userId', 'composer.userId',
      'host.userId', 'guest.userId', 'narrator.userId',
      'director.userId', 'cinematographer.userId', 'editor.userId',
      'author.userId'
    ];

    // Note: Media schema doesn't have isActive field, so we don't filter by it
    const creatorMediaQuery = {
      $or: creatorRoles.map(role => ({ [role]: userId }))
    };

    const creatorMedia = await Media.find(creatorMediaQuery)
      .select('_id title globalMediaAggregate createdAt');

    // Combine and deduplicate media IDs
    const allMediaIds = [
      ...new Set([
        ...ownedMedia.map(m => m._id.toString()),
        ...creatorMedia.map(m => m._id.toString())
      ])
    ];

    // Get total bid amount on all creator's media
    let totalBidAmount = [{ total: 0 }];
    if (allMediaIds.length > 0) {
      totalBidAmount = await Bid.aggregate([
        {
          $match: {
            mediaId: { $in: allMediaIds.map(id => new mongoose.Types.ObjectId(id)) },
            status: 'active'
          }
        },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' }
          }
        }
      ]);
    }

    // Get labels where user is owner or admin
    const labels = await Label.find({
      'admins.userId': userId
    }).select('_id name slug logo verificationStatus stats admins');

    const labelsOwned = labels.filter(label => 
      label.admins.some(admin => 
        admin.userId.toString() === userId.toString() && admin.role === 'owner'
      )
    ).length;

    const labelsAdmin = labels.length - labelsOwned;

    // Get user's label affiliations (artists/producers/etc. affiliated with labels)
    const user = await User.findById(userId).select('labelAffiliations');
    const activeAffiliations = (user?.labelAffiliations || []).filter(
      affiliation => affiliation.status === 'active'
    );

    // Get label details for affiliations
    const affiliationLabelIds = activeAffiliations.map(aff => aff.labelId);
    const affiliationLabels = await Label.find({
      _id: { $in: affiliationLabelIds }
    }).select('_id name slug logo verificationStatus stats').lean();

    // Create a map of affiliation labels to avoid duplicates
    const affiliationLabelMap = {};
    affiliationLabels.forEach(label => {
      affiliationLabelMap[label._id.toString()] = label;
    });

    // Get all media for admin labels to calculate bid totals and release counts
    const adminLabelIds = labels.map(l => l._id);
    // Query handles both ObjectId and string formats for robustness
    const adminLabelIdsStrings = adminLabelIds.map(id => id.toString());
    const adminLabelMedia = await Media.find({
      $or: [
        { 'label.labelId': { $in: adminLabelIds } }, // Match ObjectId format
        { 'label.labelId': { $in: adminLabelIdsStrings } } // Match string format
      ]
    }).select('_id label').lean();
    
    // Create a map of mediaId -> labelIds for quick lookup
    const mediaToLabelMap = {};
    const adminLabelIdsSet = new Set(adminLabelIds.map(id => id.toString()));
    
    adminLabelMedia.forEach(media => {
      const mediaIdStr = media._id.toString();
      if (!mediaToLabelMap[mediaIdStr]) {
        mediaToLabelMap[mediaIdStr] = [];
      }
      if (media.label && Array.isArray(media.label)) {
        media.label.forEach(label => {
          if (label.labelId) {
            // Compare as strings to handle both ObjectId and string formats
            const labelIdStr = label.labelId.toString();
            if (adminLabelIdsSet.has(labelIdStr)) {
              if (!mediaToLabelMap[mediaIdStr].includes(labelIdStr)) {
                mediaToLabelMap[mediaIdStr].push(labelIdStr);
              }
            }
          }
        });
      }
    });
    
    console.log(`[Creator Stats] Built media to label map:`, Object.keys(mediaToLabelMap).length, 'media items mapped to labels');
    
    const adminLabelMediaIds = adminLabelMedia.map(m => m._id);
    
    // Calculate total bid amounts and release counts for admin labels
    let adminLabelBidTotals = {};
    let adminLabelReleaseCounts = {};
    
    // Count releases per label
    adminLabelMedia.forEach(media => {
      if (media.label && Array.isArray(media.label)) {
        media.label.forEach(label => {
          if (label.labelId) {
            const labelIdStr = label.labelId.toString();
            // Check if this labelId matches any of our admin labels
            if (adminLabelIds.some(id => id.toString() === labelIdStr)) {
              adminLabelReleaseCounts[labelIdStr] = (adminLabelReleaseCounts[labelIdStr] || 0) + 1;
            }
          }
        });
      }
    });
    
    if (adminLabelMediaIds.length > 0) {
      // Get all bids for these media
      const bids = await Bid.find({
        mediaId: { $in: adminLabelMediaIds },
        status: 'active'
      }).select('mediaId amount').lean();
      
      console.log(`[Creator Stats] Found ${bids.length} bids for ${adminLabelMediaIds.length} admin label media`);
      console.log(`[Creator Stats] Media to label map:`, Object.keys(mediaToLabelMap).length, 'media items');
      
      // Sum bids by label
      bids.forEach(bid => {
        const mediaIdStr = bid.mediaId.toString();
        const labelIds = mediaToLabelMap[mediaIdStr] || [];
        if (labelIds.length === 0) {
          console.log(`[Creator Stats] Warning: No label mapping found for media ${mediaIdStr}, bid amount: ${bid.amount}`);
        }
        labelIds.forEach(labelIdStr => {
          const currentTotal = adminLabelBidTotals[labelIdStr] || 0;
          adminLabelBidTotals[labelIdStr] = currentTotal + (bid.amount || 0);
          console.log(`[Creator Stats] Adding bid ${bid.amount} to label ${labelIdStr}, new total: ${adminLabelBidTotals[labelIdStr]}`);
        });
      });
      
      console.log(`[Creator Stats] Final admin label bid totals:`, adminLabelBidTotals);
    }

    // Format labels with role information
    const formattedAdminLabels = labels.map(label => {
      const adminEntry = label.admins.find(admin => 
        admin.userId.toString() === userId.toString()
      );
      // Use calculated total from bids, fallback to stored stats
      const calculatedTotal = adminLabelBidTotals[label._id.toString()] !== undefined
        ? adminLabelBidTotals[label._id.toString()]
        : (label.stats?.globalLabelAggregate || 0);
      
      // Calculate release count from actual media (fallback to stored stats)
      const calculatedReleaseCount = adminLabelReleaseCounts[label._id.toString()] !== undefined
        ? adminLabelReleaseCounts[label._id.toString()]
        : (label.stats?.releaseCount || 0);
      
      return {
        _id: label._id,
        name: label.name,
        slug: label.slug,
        profilePicture: label.profilePicture,
        verificationStatus: label.verificationStatus,
        globalLabelAggregate: calculatedTotal,
        artistCount: label.stats?.artistCount || 0,
        releaseCount: calculatedReleaseCount,
        role: adminEntry?.role || 'admin', // 'owner' or 'admin'
        relationshipType: 'admin' // To distinguish from affiliations
      };
    });

    // Get all media for affiliation labels to calculate bid totals and release counts
    // Note: affiliationLabelIds was already defined above, reuse it
    // Query handles both ObjectId and string formats for robustness
    const affiliationLabelIdsStrings = affiliationLabelIds.map(id => id.toString());
    const affiliationLabelMedia = await Media.find({
      $or: [
        { 'label.labelId': { $in: affiliationLabelIds } }, // Match ObjectId format
        { 'label.labelId': { $in: affiliationLabelIdsStrings } } // Match string format
      ]
    }).select('_id label').lean();
    
    // Create a map of mediaId -> labelIds for quick lookup
    const affiliationMediaToLabelMap = {};
    const affiliationLabelIdsSet = new Set(affiliationLabelIds.map(id => id.toString()));
    
    affiliationLabelMedia.forEach(media => {
      const mediaIdStr = media._id.toString();
      if (!affiliationMediaToLabelMap[mediaIdStr]) {
        affiliationMediaToLabelMap[mediaIdStr] = [];
      }
      if (media.label && Array.isArray(media.label)) {
        media.label.forEach(label => {
          if (label.labelId) {
            // Compare as strings to handle both ObjectId and string formats
            const labelIdStr = label.labelId.toString();
            if (affiliationLabelIdsSet.has(labelIdStr)) {
              if (!affiliationMediaToLabelMap[mediaIdStr].includes(labelIdStr)) {
                affiliationMediaToLabelMap[mediaIdStr].push(labelIdStr);
              }
            }
          }
        });
      }
    });
    
    const affiliationLabelMediaIds = affiliationLabelMedia.map(m => m._id);
    
    // Calculate total bid amounts and release counts for affiliation labels
    let affiliationLabelBidTotals = {};
    let affiliationLabelReleaseCounts = {};
    
    // Count releases per label
    affiliationLabelMedia.forEach(media => {
      if (media.label && Array.isArray(media.label)) {
        media.label.forEach(label => {
          if (label.labelId) {
            const labelIdStr = label.labelId.toString();
            // Check if this labelId matches any of our affiliation labels
            if (affiliationLabelIds.some(id => id.toString() === labelIdStr)) {
              affiliationLabelReleaseCounts[labelIdStr] = (affiliationLabelReleaseCounts[labelIdStr] || 0) + 1;
            }
          }
        });
      }
    });
    
    if (affiliationLabelMediaIds.length > 0) {
      // Get all bids for these media
      const bids = await Bid.find({
        mediaId: { $in: affiliationLabelMediaIds },
        status: 'active'
      }).select('mediaId amount').lean();
      
      // Sum bids by label
      bids.forEach(bid => {
        const mediaIdStr = bid.mediaId.toString();
        const labelIds = affiliationMediaToLabelMap[mediaIdStr] || [];
        labelIds.forEach(labelIdStr => {
          affiliationLabelBidTotals[labelIdStr] = (affiliationLabelBidTotals[labelIdStr] || 0) + (bid.amount || 0);
        });
      });
    }

    // Format affiliation labels with role information
    const formattedAffiliationLabels = activeAffiliations.map(affiliation => {
      const label = affiliationLabelMap[affiliation.labelId.toString()];
      if (!label) return null; // Skip if label not found
      
      // Use calculated total from bids, fallback to stored stats
      const calculatedTotal = affiliationLabelBidTotals[label._id.toString()] !== undefined
        ? affiliationLabelBidTotals[label._id.toString()]
        : (label.stats?.globalLabelAggregate || 0);
      
      // Calculate release count from actual media (fallback to stored stats)
      const calculatedReleaseCount = affiliationLabelReleaseCounts[label._id.toString()] !== undefined
        ? affiliationLabelReleaseCounts[label._id.toString()]
        : (label.stats?.releaseCount || 0);
      
      return {
        _id: label._id,
        name: label.name,
        slug: label.slug,
        profilePicture: label.profilePicture,
        verificationStatus: label.verificationStatus,
        globalLabelAggregate: calculatedTotal,
        artistCount: label.stats?.artistCount || 0,
        releaseCount: calculatedReleaseCount,
        role: affiliation.role, // 'artist', 'producer', 'manager', 'staff'
        relationshipType: 'affiliation' // To distinguish from admin roles
      };
    }).filter(Boolean); // Remove null entries

    // Combine and deduplicate (if user is both admin and affiliate, show admin role)
    const allLabelsMap = new Map();
    
    // Add admin labels first (they take precedence)
    formattedAdminLabels.forEach(label => {
      allLabelsMap.set(label._id.toString(), label);
    });
    
    // Add affiliation labels (only if not already in map)
    formattedAffiliationLabels.forEach(label => {
      if (!allLabelsMap.has(label._id.toString())) {
        allLabelsMap.set(label._id.toString(), label);
      }
    });

    const allLabels = Array.from(allLabelsMap.values());

    // Get recent media (last 5)
    // Note: Media schema doesn't have isActive field, so we don't filter by it
    const recentMedia = await Media.find({
      $or: [
        { 'mediaOwners.userId': userId },
        ...creatorRoles.map(role => ({ [role]: userId }))
      ]
    })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('_id uuid title artist coverArt globalMediaAggregate createdAt');

    res.json({
      stats: {
        totalMedia: allMediaIds.length,
        ownedMedia: ownedMedia.length,
        creatorMedia: creatorMedia.length,
        totalBidAmount: totalBidAmount[0]?.total || 0,
        labelsOwned,
        labelsAdmin,
        labelsAffiliated: activeAffiliations.length,
        totalLabels: allLabels.length
      },
      recentMedia,
      labels: allLabels
    });
  } catch (error) {
    console.error('Error fetching creator stats:', error);
    res.status(500).json({
      error: 'Error fetching creator stats',
      details: error.message
    });
  }
});

// Get user's owned media (media where user is mediaOwner)
// @route   GET /api/users/me/my-media
// @desc    Get media where current user is a media owner
// @access  Private
router.get('/me/my-media', authMiddleware, async (req, res) => {
  try {
    const Media = require('../models/Media');
    const Bid = require('../models/Bid');

    const userId = req.user._id;
    const { page = 1, limit = 20, sortBy = 'createdAt', sortOrder = 'desc' } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Build query for media where user is owner
    // Note: Media schema doesn't have isActive field, so we don't filter by it
    const query = {
      'mediaOwners.userId': userId
    };

    // Build sort object
    const sortObj = {};
    if (sortBy === 'globalMediaAggregate' || sortBy === 'totalBidAmount') {
      sortObj.globalMediaAggregate = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'title') {
      sortObj.title = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'createdAt' || sortBy === 'uploadedAt') {
      sortObj.createdAt = sortOrder === 'desc' ? -1 : 1;
    } else {
      sortObj.createdAt = -1; // Default
    }

    // Fetch media with pagination
    const media = await Media.find(query)
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit))
      .select('_id uuid title artist featuring creatorDisplay host author coverArt globalMediaAggregate createdAt uploadedAt mediaOwners contentForm contentType podcastSeries')
      .populate('podcastSeries', 'title');

    const total = await Media.countDocuments(query);

    // Get bid counts and totals for each media
    const mediaIds = media.map(m => m._id);
    console.log(`[My Media] Querying bids for ${mediaIds.length} media items`);
    console.log(`[My Media] Media IDs:`, mediaIds.map(id => id.toString()));
    
    // First, let's check if bids exist for these media
    const allBids = await Bid.find({
      mediaId: { $in: mediaIds },
      status: 'active'
    }).select('mediaId amount').lean();
    
    console.log(`[My Media] Found ${allBids.length} total bids for these media`);
    allBids.forEach(bid => {
      console.log(`[My Media] Bid: mediaId=${bid.mediaId.toString()}, amount=${bid.amount}`);
    });
    
    const bidStats = await Bid.aggregate([
      {
        $match: {
          mediaId: { $in: mediaIds },
          status: 'active'
        }
      },
      {
        $group: {
          _id: '$mediaId',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      }
    ]);

    console.log(`[My Media] Found ${bidStats.length} media with bids for ${mediaIds.length} media items`);
    
    const bidCountMap = {};
    const bidTotalMap = {};
    bidStats.forEach(item => {
      const mediaIdStr = item._id.toString();
      bidCountMap[mediaIdStr] = item.count;
      bidTotalMap[mediaIdStr] = item.totalAmount;
      console.log(`[My Media] Media ${mediaIdStr}: ${item.count} bids, total: ${item.totalAmount}`);
    });

    // Format response with ownership info
    const formattedMedia = media.map(m => {
      const ownerInfo = m.mediaOwners.find(owner => 
        owner.userId.toString() === userId.toString()
      );

      const artistName = resolveCreatorDisplay(m);

      // Calculate total bid amount from actual bids (fallback to stored value if bids not found)
      const mediaIdStr = m._id.toString();
      const calculatedTotal = bidTotalMap[mediaIdStr];
      const storedTotal = m.globalMediaAggregate || 0;
      const totalBidAmount = calculatedTotal !== undefined 
        ? calculatedTotal 
        : storedTotal;
      
      if (calculatedTotal === undefined) {
        console.log(`[My Media] Warning: No bid stats found for media ${mediaIdStr} (${m.title}), using stored value: ${storedTotal}`);
      } else {
        console.log(`[My Media] Media ${mediaIdStr} (${m.title}): calculated=${calculatedTotal}, stored=${storedTotal}, using=${totalBidAmount}`);
      }

      return {
        _id: m._id,
        uuid: m.uuid,
        title: m.title,
        artist: artistName,
        coverArt: m.coverArt,
        globalMediaAggregate: totalBidAmount, // Use calculated total from bids
        bidCount: bidCountMap[mediaIdStr] || 0,
        createdAt: m.createdAt,
        uploadedAt: m.uploadedAt || m.createdAt,
        ownershipPercentage: ownerInfo?.percentage || 0,
        ownershipRole: ownerInfo?.role || 'creator',
        isVerifiedOwner: ownerInfo?.verified || false
      };
    });

    res.json({
      media: formattedMedia,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching user owned media:', error);
    res.status(500).json({
      error: 'Error fetching owned media',
      details: error.message
    });
  }
});

const PROFILE_SOCIAL_KEYS = ['instagram', 'facebook', 'soundcloud', 'spotify', 'youtube', 'twitter'];

function assignProfileText(user, field, value, maxLength) {
  if (value === undefined) return null;
  if (typeof value !== 'string') {
    return { status: 400, body: { error: `${field} must be text`, field } };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return { status: 400, body: { error: `${field} is too long`, field } };
  }
  user[field] = trimmed;
  return null;
}

function assignSocialMedia(user, socialMedia) {
  if (socialMedia === undefined) return null;
  if (!socialMedia || typeof socialMedia !== 'object' || Array.isArray(socialMedia)) {
    return { status: 400, body: { error: 'socialMedia must be an object', field: 'socialMedia' } };
  }
  if (!user.socialMedia) user.socialMedia = {};
  for (const key of PROFILE_SOCIAL_KEYS) {
    if (socialMedia[key] === undefined) continue;
    const value = socialMedia[key];
    if (value === null || value === '') {
      user.socialMedia[key] = null;
      continue;
    }
    if (typeof value !== 'string' || value.trim().length > 300) {
      return { status: 400, body: { error: `Invalid ${key} link`, field: `socialMedia.${key}` } };
    }
    user.socialMedia[key] = value.trim();
  }
  return null;
}

async function findProfileSubject(req) {
  if (req.params.userId) {
    return User.findByIdentifier(req.params.userId);
  }
  return User.findById(req.user._id);
}

// Update user profile (excluding profile picture).
// Admins update another account with PUT /admin/:userId/profile.
async function handleProfileUpdate(req, res) {
  try {
    const {
      homeLocation,
      secondaryLocation,
      locations,
      username,
      onboarding,
      preferences,
      givenName,
      familyName,
      cellPhone,
      socialMedia,
    } = req.body;

    const user = await findProfileSubject(req);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Handle username update with validation
    if (username !== undefined && username !== user.username) {
      // Trim whitespace
      const trimmedUsername = username.trim();
      
      // Validate username format
      // Allow: alphanumeric, underscores, hyphens
      // Length: 3-20 characters
      const usernameRegex = /^[a-zA-Z0-9_-]{3,20}$/;
      
      if (!trimmedUsername) {
        return res.status(400).json({ error: 'Username cannot be empty', field: 'username' });
      }
      
      if (trimmedUsername.length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 characters long', field: 'username' });
      }
      
      if (trimmedUsername.length > 20) {
        return res.status(400).json({ error: 'Username must be no more than 20 characters long', field: 'username' });
      }
      
      if (!usernameRegex.test(trimmedUsername)) {
        return res.status(400).json({ 
          error: 'Username can only contain letters, numbers, underscores, and hyphens', 
          field: 'username' 
        });
      }
      
      // Check for uniqueness (case-insensitive)
      const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const existingUser = await User.findOne({ 
        username: { $regex: new RegExp(`^${escapeRegex(trimmedUsername)}$`, 'i') },
        _id: { $ne: user._id } // Exclude current user
      });
      
      if (existingUser) {
        return res.status(400).json({ 
          error: 'Username already in use', 
          field: 'username' 
        });
      }
      
      // Username is valid and unique, update it
      user.username = trimmedUsername;
    }

    // Handle location updates
    // Support both new format (homeLocation/secondaryLocation) and legacy (locations)
    let shouldBackfillBidLocations = false;
    let shouldAutoJoinLocationParties = false;
    const homeLocationChanged = homeLocation !== undefined || (locations && locations.primary !== undefined);
    if (homeLocationChanged) {
      const locationData = homeLocation || locations?.primary;
      if (locationData) {
        const {
          applyResolvedLocation,
          getUserBidLocation,
          isStampableLocation,
        } = require('../utils/locationUtils');
        const oldHomeLocation = user.homeLocation ? { ...user.homeLocation } : null;
        const hadStampableBidLocation = isStampableLocation(
          getUserBidLocation({
            homeLocation: oldHomeLocation,
            secondaryLocation: user.secondaryLocation,
          })
        );
        user.homeLocation = applyResolvedLocation(locationData, user.homeLocation);
        
        // Check if location actually changed (for auto-join logic)
        const locationChanged = !oldHomeLocation || 
          oldHomeLocation.city !== user.homeLocation.city ||
          oldHomeLocation.region !== user.homeLocation.region ||
          oldHomeLocation.country !== user.homeLocation.country ||
          oldHomeLocation.countryCode !== user.homeLocation.countryCode ||
          oldHomeLocation.placeId !== user.homeLocation.placeId;

        // First Mapbox-resolvable home (and no stampable secondary): backfill prior tips
        shouldBackfillBidLocations =
          !hadStampableBidLocation && isStampableLocation(user.homeLocation);
        
        // Join matching location parties after the profile is saved.
        shouldAutoJoinLocationParties = Boolean(
          locationChanged && user.homeLocation?.countryCode
        );
      }
    }
    
    if (secondaryLocation !== undefined || (locations && locations.secondary !== undefined)) {
      const secondaryData = secondaryLocation !== undefined ? secondaryLocation : locations?.secondary;
      if (secondaryData === null || (secondaryData && Object.keys(secondaryData).length === 0 && !secondaryData.city && !secondaryData.country)) {
        // Remove secondary location
        user.secondaryLocation = null;
      } else if (secondaryData) {
        const { applyResolvedLocation } = require('../utils/locationUtils');
        user.secondaryLocation = applyResolvedLocation(secondaryData, user.secondaryLocation);
      }
    }

    const { normalizeTagForStorage, getTagMatchKey } = require('../utils/tagNormalizer');

    if (preferences?.favoriteTags !== undefined) {
      if (!user.preferences) {
        user.preferences = {};
      }
      if (!Array.isArray(preferences.favoriteTags)) {
        return res.status(400).json({
          error: 'favoriteTags must be an array',
          field: 'preferences.favoriteTags',
        });
      }
      if (preferences.favoriteTags.length > 10) {
        return res.status(400).json({
          error: 'You can select at most 10 favourite tags',
          field: 'preferences.favoriteTags',
        });
      }

      const canonicalTags = [];
      const seenFavoriteTags = new Set();
      for (const tag of preferences.favoriteTags) {
        if (typeof tag !== 'string') continue;
        const display = normalizeTagForStorage(tag.trim());
        if (!display) continue;
        const key = getTagMatchKey(display);
        if (seenFavoriteTags.has(key)) continue;
        seenFavoriteTags.add(key);
        canonicalTags.push(display);
      }

      user.preferences.favoriteTags = canonicalTags;
    }

    if (onboarding) {
      if (!user.onboarding) {
        user.onboarding = {};
      }

      const parseOnboardingDate = (value, field) => {
        if (value === null || value === undefined) return null;
        const parsed = value ? new Date(value) : new Date();
        if (Number.isNaN(parsed.getTime())) {
          throw new Error(field);
        }
        return parsed;
      };

      try {
        if (onboarding.completedAt !== undefined) {
          user.onboarding.completedAt = parseOnboardingDate(
            onboarding.completedAt,
            'onboarding.completedAt'
          );
        }
        if (onboarding.favoriteTagsSelectedAt !== undefined) {
          user.onboarding.favoriteTagsSelectedAt = parseOnboardingDate(
            onboarding.favoriteTagsSelectedAt,
            'onboarding.favoriteTagsSelectedAt'
          );
        }
        if (onboarding.importPromptSeenAt !== undefined) {
          user.onboarding.importPromptSeenAt = parseOnboardingDate(
            onboarding.importPromptSeenAt,
            'onboarding.importPromptSeenAt'
          );
        }
        if (onboarding.importSkipped !== undefined) {
          user.onboarding.importSkipped = Boolean(onboarding.importSkipped);
        }
        if (onboarding.notificationsPromptSeenAt !== undefined) {
          user.onboarding.notificationsPromptSeenAt = parseOnboardingDate(
            onboarding.notificationsPromptSeenAt,
            'onboarding.notificationsPromptSeenAt'
          );
        }
      } catch (fieldError) {
        return res.status(400).json({
          error: 'Invalid onboarding timestamp',
          field: String(fieldError.message),
        });
      }
    }

    const nameError = assignProfileText(user, 'givenName', givenName, 80)
      || assignProfileText(user, 'familyName', familyName, 80)
      || assignProfileText(user, 'cellPhone', cellPhone, 32);
    if (nameError) return res.status(nameError.status).json(nameError.body);

    const socialError = assignSocialMedia(user, socialMedia);
    if (socialError) return res.status(socialError.status).json(socialError.body);
    
    // Save user with validation
    try {
      await user.save();
    } catch (saveError) {
      // Handle MongoDB duplicate key error (race condition)
      if (saveError.code === 11000) {
        const field = Object.keys(saveError.keyPattern)[0];
        if (field === 'username') {
          return res.status(400).json({ 
            error: 'Username already in use', 
            field: 'username' 
          });
        }
      }
      throw saveError;
    }

    // Backfill prior tips with first home (async — don't block profile response)
    if (shouldBackfillBidLocations) {
      const { backfillUserBidLocationSnapshots } = require('../services/bidLocationBackfillService');
      backfillUserBidLocationSnapshots(user)
        .then(({ matched, modified }) => {
          if (matched > 0) {
            console.log(
              `Backfilled bid locations for user ${user._id}: ${modified}/${matched} tips updated`
            );
          }
        })
        .catch((error) => {
          console.error('Error backfilling bid location snapshots:', error);
        });
    }

    // Location-party lookup can scan and create several parties. The home
    // place is already saved, so finish joining after the response.
    if (shouldAutoJoinLocationParties) {
      const { autoJoinLocationParties } = require('../services/partyAutoJoinService');
      autoJoinLocationParties(user).catch((error) => {
        console.error('Error auto-joining location parties:', error);
      });
    }

    if (req.params.userId && String(user._id) !== String(req.user._id)) {
      console.log(`Admin ${req.user.username || req.user._id} updated profile for ${user.username} (${user._id})`);
    }

    const updatedUser = await User.findById(user._id).select('-password');
    const { withWelcomeCreditOffer } = require('../utils/betaCreditHelper');
    res.json({ message: 'Profile updated successfully', user: withWelcomeCreditOffer(updatedUser) });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ error: 'Error updating profile', details: error.message });
  }
}

router.put('/profile', authMiddleware, handleProfileUpdate);
router.put('/admin/:userId/profile', authMiddleware, adminMiddleware, handleProfileUpdate);

// Update social media URL
router.put('/profile/social-media', authMiddleware, async (req, res) => {
  try {
    const { platform, url } = req.body;
    
    if (!platform || !url) {
      return res.status(400).json({ error: 'Platform and URL are required' });
    }

    const validPlatforms = ['facebook', 'instagram', 'soundcloud', 'spotify', 'youtube', 'twitter'];
    if (!validPlatforms.includes(platform)) {
      return res.status(400).json({ error: 'Invalid platform' });
    }

    // Validate URL format
    const urlPatterns = {
      facebook: /^https?:\/\/(www\.)?facebook\.com\/[a-zA-Z0-9.]+/,
      instagram: /^https?:\/\/(www\.)?instagram\.com\/[a-zA-Z0-9._]+/,
      soundcloud: /^https?:\/\/(www\.)?soundcloud\.com\/[a-zA-Z0-9._-]+/,
      spotify: /^https?:\/\/(open\.)?spotify\.com\/[a-zA-Z0-9/]+/,
      youtube: /^https?:\/\/(www\.)?youtube\.com\/[a-zA-Z0-9/]+/,
      twitter: /^https?:\/\/(www\.)?twitter\.com\/[a-zA-Z0-9_]+/
    };

    if (!urlPatterns[platform].test(url)) {
      return res.status(400).json({ error: `Invalid ${platform} URL format` });
    }

    // Update the social media URL in top-level socialMedia
    const updateField = `socialMedia.${platform}`;
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { [updateField]: url },
      { new: true }
    ).select('-password');

    if (!user) return res.status(404).json({ error: 'User not found' });

    res.json({ 
      message: `${platform} URL updated successfully`, 
      user,
      socialMedia: user.socialMedia 
    });
  } catch (error) {
    res.status(500).json({ error: 'Error updating social media URL', details: error.message });
  }
});

// Profile Picture Upload Route
// @route   PUT /api/users/notification-preferences
// @desc    Update user notification preferences
// @access  Private
router.put('/notification-preferences', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.userId || req.user._id;
    const user = await User.findById(userId);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const {
      bid_received,
      bid_outbid,
      comment_reply,
      tune_bytes_earned,
      email,
      anonymousMode,
    } = req.body;

    // Initialize preferences if they don't exist
    if (!user.preferences) {
      user.preferences = {};
    }
    if (!user.preferences.notifications) {
      user.preferences.notifications = {};
    }
    if (!user.preferences.notifications.types) {
      user.preferences.notifications.types = {};
    }

    // Update notification types (only the ones that are optional)
    if (bid_received !== undefined) user.preferences.notifications.types.bid_received = bid_received;
    if (bid_outbid !== undefined) user.preferences.notifications.types.bid_outbid = bid_outbid;
    if (comment_reply !== undefined) user.preferences.notifications.types.comment_reply = comment_reply;
    if (tune_bytes_earned !== undefined) user.preferences.notifications.types.tune_bytes_earned = tune_bytes_earned;

    // Update delivery methods (only email - SMS removed)
    if (email !== undefined) user.preferences.notifications.email = email;
    if (req.body.push !== undefined) user.preferences.notifications.push = Boolean(req.body.push);

    // Update privacy settings
    if (anonymousMode !== undefined) user.preferences.anonymousMode = anonymousMode;

    await user.save();

    res.json({
      success: true,
      message: 'Notification preferences updated successfully',
      preferences: user.preferences.notifications,
    });
  } catch (error) {
    console.error('Error updating notification preferences:', error);
    res.status(500).json({ error: 'Failed to update notification preferences' });
  }
});

async function handleProfilePicUpload(req, res) {
  try {
      if (!req.file) {
          console.log("❌ No file uploaded");
          return res.status(400).json({ error: 'No file uploaded' });
      }

      const subject = await findProfileSubject(req);
      if (!subject) {
          console.log("❌ User not found");
          return res.status(404).json({ error: 'User not found' });
      }

      // Use custom domain URL via getPublicUrl (uses R2_PUBLIC_URL env var)
      // req.file.key contains the S3 key (e.g., "profile-pictures/userId-timestamp.jpg")
      // req.file.location is the default R2 URL, but we want the custom domain
      const profilePicPath = req.file.key ? getPublicUrl(req.file.key) : (req.file.location || getPublicUrl(`profile-pictures/${req.file.filename}`));

      console.log(`📸 Saving profile pic: ${profilePicPath} for user ${subject._id}`);

      const user = await User.findByIdAndUpdate(
          subject._id,
          { $set: { profilePic: profilePicPath } },
          { new: true, projection: { profilePic: 1, _id: 1 } }
      );

      if (!user) {
          console.log("❌ User not found");
          return res.status(404).json({ error: 'User not found' });
      }

      console.log("✅ Profile picture updated:", user.profilePic);
      res.json({ message: 'Profile picture updated successfully', user });
  } catch (error) {
      console.error('Error updating profile picture:', error.message);
      res.status(500).json({ error: 'Error updating profile picture', details: error.message });
  }
}

router.put('/profile-pic', authMiddleware, upload.single('profilePic'), processAndUploadImage, handleProfilePicUpload);
router.put('/admin/:userId/profile-pic', authMiddleware, adminMiddleware, upload.single('profilePic'), processAndUploadImage, handleProfilePicUpload);

const DEFAULT_PROFILE_PIC =
  'https://uploads.tuneable.stream/profile-pictures/default-profile.png';

// @route   DELETE /api/users/profile-pic
// @desc    Remove profile picture and reset to the default avatar
// @access  Private
async function handleProfilePicRemoval(req, res) {
  try {
    const user = await findProfileSubject(req);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!user.profilePic || user.profilePic === DEFAULT_PROFILE_PIC) {
      return res.json({
        message: 'Profile picture already using default',
        user: { _id: user._id, profilePic: DEFAULT_PROFILE_PIC }
      });
    }

    user.profilePic = DEFAULT_PROFILE_PIC;
    await user.save();

    console.log(`✅ Profile picture removed for user ${user._id}`);
    res.json({
      message: 'Profile picture removed successfully',
      user: { _id: user._id, profilePic: user.profilePic }
    });
  } catch (error) {
    console.error('Error removing profile picture:', error.message);
    res.status(500).json({ error: 'Error removing profile picture', details: error.message });
  }
}

router.delete('/profile-pic', authMiddleware, handleProfilePicRemoval);
router.delete('/admin/:userId/profile-pic', authMiddleware, adminMiddleware, handleProfilePicRemoval);

// @route   POST /api/users/make-admin/:userId
// @desc    Grant the admin role. Requires an existing admin.
// @access  Private (Admin)
router.post('/make-admin/:userId', adminMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Add admin role if not already present
    if (!user.role.includes('admin')) {
      user.role.push('admin');
      await user.save();
    }
    
    res.json({ 
      message: 'User promoted to admin', 
      user: { 
        _id: user._id, 
        username: user.username, 
        role: user.role 
      } 
    });
  } catch (error) {
    console.error('Error promoting user to admin:', error);
    res.status(500).json({ error: 'Failed to promote user to admin' });
  }
});

async function setUserBlocked(req, res, shouldBlock) {
  try {
    const target = await User.findByIdentifier(req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target._id.toString() === req.user._id.toString()) {
      return res.status(400).json({ error: 'You cannot block yourself' });
    }

    const update = shouldBlock
      ? { $addToSet: { blockedUsers: target._id } }
      : { $pull: { blockedUsers: target._id } };
    await User.updateOne({ _id: req.user._id }, update);

    return res.json({
      blocked: shouldBlock,
      userId: target.uuid || String(target._id),
    });
  } catch (error) {
    console.error(`Error ${shouldBlock ? 'blocking' : 'unblocking'} user:`, error);
    return res.status(500).json({
      error: shouldBlock ? 'Failed to block user' : 'Failed to unblock user',
    });
  }
}

/**
 * @route   POST /api/users/:userId/block
 * @desc    Block a user so their profile and activity can be hidden
 * @access  Private
 */
router.post('/:userId/block', authMiddleware, (req, res) => setUserBlocked(req, res, true));

/**
 * @route   DELETE /api/users/:userId/block
 * @desc    Unblock a previously blocked user
 * @access  Private
 */
router.delete('/:userId/block', authMiddleware, (req, res) => setUserBlocked(req, res, false));

// @desc    Get comprehensive user profile with bidding history
// @access  Public (for viewing user profiles), but authenticated users see their own data
router.get('/:userId/profile', async (req, res) => {
  try {
    // Optionally check for authentication token - don't fail if missing
    // This allows public access while still detecting if user is viewing their own profile
    
    let authenticatedUser = null;
    const authHeader = req.headers.authorization;
    if (authHeader) {
      try {
        const token = authHeader.split(' ')[1];
        if (token) {
          const decoded = jwt.verify(token, SECRET_KEY);
          // Fetch user by UUID or ObjectId
          if (decoded.userId && decoded.userId.includes('-')) {
            authenticatedUser = await User.findOne({ uuid: decoded.userId }).select('_id uuid username email role blockedUsers passwordChangedAt');
          } else if (mongoose.Types.ObjectId.isValid(decoded.userId)) {
            authenticatedUser = await User.findById(decoded.userId).select('_id uuid username email role blockedUsers passwordChangedAt');
          }
          if (isTokenRevoked(decoded, authenticatedUser)) {
            authenticatedUser = null;
          }
        }
      } catch (tokenError) {
        // Invalid token, but that's OK - continue without authentication
        console.log('⚠️  Optional auth failed (invalid token):', tokenError.message);
      }
    }
    
    // Set req.user if authenticated, otherwise leave it undefined
    if (authenticatedUser) {
      req.user = authenticatedUser;
      console.log('✅ Optional auth successful for:', authenticatedUser.username);
    }
    
    const { userId } = req.params;

    // Find user by username, UUID, or ObjectId
    let user = await User.findByIdentifier(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { blockedByMe, blockedMe } = req.user
      ? await getBlockState(req.user._id, user._id)
      : { blockedByMe: false, blockedMe: false };
    const isAdminViewer = Array.isArray(req.user?.role) && req.user.role.includes('admin');
    if (blockedMe && !isAdminViewer) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (blockedByMe && !isAdminViewer) {
      // Enough to render the header and an Unblock action, nothing more.
      return res.json({
        message: 'User profile fetched successfully',
        user: {
          _id: user._id,
          id: user.uuid || String(user._id),
          uuid: user.uuid,
          username: user.username,
          profilePic: user.profilePic,
        },
        blockedByMe: true,
        stats: { totalBids: 0, totalAmountBid: 0, averageBidAmount: 0, uniqueSongsCount: 0 },
        topBids: [],
        mediaWithBids: [],
      });
    }
    
    // Convert to plain object to ensure all fields are accessible
    // Use toObject() with { flattenMaps: true } to handle nested objects properly
    const userObj = user.toObject ? user.toObject({ flattenMaps: true }) : user;

    // Get user's bidding history with media details
    const Bid = require('../models/Bid');
    const Media = require('../models/Media');
    
    const [userBids, bidStatsByStatus] = await Promise.all([
      Bid.find({ userId: userObj._id })
        .populate({
          path: 'mediaId',
          model: 'Media',
          select: 'title artist coverArt duration globalMediaAggregate uuid slug _id contentType contentForm tags', // Updated to schema grammar - added tags
        })
        .populate({
          path: 'partyId',
          model: 'Party',
          select: 'name partyCode uuid _id',
        })
        .sort({ createdAt: -1 }) // Most recent bids first
        .limit(50), // Limit to 50 most recent bids for display
      // Header stats must match tip history, which counts every bid, without loading them all.
      Bid.aggregate([
        { $match: { userId: userObj._id } },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: { $ifNull: ['$amount', 0] } },
            mediaIds: { $addToSet: '$mediaId' },
          },
        },
      ]),
    ]);

    let totalBids = 0;
    let totalAmountBid = 0;
    const activeMediaIds = new Set();
    for (const row of bidStatsByStatus) {
      totalBids += row.count || 0;
      totalAmountBid += row.amount || 0;
      if (row._id === 'active') {
        for (const mediaId of row.mediaIds || []) {
          if (mediaId) activeMediaIds.add(mediaId.toString());
        }
      }
    }
    const averageBidAmount = totalBids > 0 ? totalAmountBid / totalBids : 0;
    
    // Calculate global user statistics
    const globalUserBids = totalBids;
    const globalUserBidAvg = averageBidAmount;
    
    // Calculate global user aggregate rank
    // This is a simplified calculation - in production, this would be more complex
    const userAggregateRank = await User.countDocuments();
    
    // Get unique media items bid on - from ACTIVE bids only (matches tune library which only shows active bids)
    const uniqueMedia = [...activeMediaIds];
    
    // Get top 5 highest bids
    const topBids = [...userBids]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    // Group bids by media for display
    const bidsByMedia = {};
    userBids.forEach(bid => {
      if (bid.mediaId) {
        const mediaId = bid.mediaId._id.toString();
        if (!bidsByMedia[mediaId]) {
          // Transform Media artist array to string for frontend compatibility
          const artistName = Array.isArray(bid.mediaId.artist) && bid.mediaId.artist.length > 0
            ? bid.mediaId.artist[0].name
            : 'Unknown Artist';
            
          bidsByMedia[mediaId] = {
            media: {
              ...bid.mediaId.toObject ? bid.mediaId.toObject() : bid.mediaId,
              artist: artistName, // Transform for frontend compatibility
              tags: bid.mediaId.tags || []
            },
            bids: [],
            totalAmount: 0,
            bidCount: 0,
          };
        }
        bidsByMedia[mediaId].bids.push(bid);
        bidsByMedia[mediaId].totalAmount += bid.amount;
        bidsByMedia[mediaId].bidCount += 1;
      }
    });

    // Convert to array and sort by total amount bid
    const mediaWithBids = Object.values(bidsByMedia)  
      .sort((a, b) => b.totalAmount - a.totalAmount);

    // Check if user is viewing their own profile (authenticated)
    // Also check if userId in URL matches the user being viewed (even without auth)
    // This handles cases where the route is public but user is viewing themselves
    const isOwnProfile = req.user && (
      req.user.userId?.toString() === userObj._id.toString() || 
      req.user._id?.toString() === userObj._id.toString() ||
      req.user.uuid === userObj.uuid
    );
    const canSeePrivateProfile = Boolean(isOwnProfile || isAdminViewer);

    // Explicitly access socialMedia - ensure it's included
    // Access from both the original user document and converted object
    const socialMediaFromDoc = user.socialMedia || {};
    const socialMediaFromObj = userObj.socialMedia || {};
    
    // Use whichever has data, preferring the converted object
    // Include the object even if it only has null values - the keys matter
    const socialMediaData = (socialMediaFromObj && typeof socialMediaFromObj === 'object' && !Array.isArray(socialMediaFromObj))
      ? { ...socialMediaFromObj }
      : (socialMediaFromDoc && typeof socialMediaFromDoc === 'object' && !Array.isArray(socialMediaFromDoc))
        ? { ...socialMediaFromDoc }
        : {};

    let ownedMediaTuneBytes = 0;
    if (userObj.creatorProfile?.verificationStatus === 'verified') {
      try {
        ownedMediaTuneBytes = await sumTuneBytesGeneratedByOwnedMedia(userObj._id);
      } catch (ownedTuneBytesError) {
        console.error('Error summing TuneBytes generated by owned media:', ownedTuneBytesError);
      }
    }

    const userResponse = {
      id: userObj.uuid, // Use UUID as primary ID for external API
      uuid: userObj.uuid,
      _id: userObj._id,
      username: userObj.username,
      profilePic: userObj.profilePic,
      homeLocation: userObj.homeLocation || null,
      secondaryLocation: userObj.secondaryLocation || null,
      role: userObj.role,
      createdAt: userObj.createdAt,
      updatedAt: userObj.updatedAt,
      globalUserAggregateRank: userAggregateRank,
      globalUserBidAvg: globalUserBidAvg,
      globalUserBids: globalUserBids,
      tuneBytes: displayedProfileTuneBytes(userObj, ownedMediaTuneBytes),
      socialMedia: socialMediaData,
      creatorProfile: userObj.creatorProfile,
    };

    if (isOwnProfile) {
      userResponse.email = userObj.email;
      userResponse.balance = userObj.balance;
      userResponse.personalInviteCode = userObj.personalInviteCode;
      userResponse.cellPhone = userObj.cellPhone || '';
      userResponse.isActive = userObj.isActive;
      userResponse.preferences = userObj.preferences;
    } else if (isAdminViewer) {
      userResponse.email = userObj.email;
      userResponse.cellPhone = userObj.cellPhone || '';
    }

    // Anonymous mode hides names and social links from everyone except the owner and admins.
    if (userObj.preferences?.anonymousMode && !canSeePrivateProfile) {
      // Remove givenName and familyName from response
      // They're not explicitly included above, but we'll ensure they're not
      delete userResponse.givenName;
      delete userResponse.familyName;
      // Also hide from creatorProfile if it exists
      if (userResponse.creatorProfile) {
        delete userResponse.creatorProfile.artistName; // If artistName contains real name
      }
      // Hide social media links in anonymous mode (now top-level)
      if (userResponse.socialMedia) {
        delete userResponse.socialMedia;
      }
    } else {
      if (userObj.givenName !== undefined) userResponse.givenName = userObj.givenName;
      if (userObj.familyName !== undefined) userResponse.familyName = userObj.familyName;
    }
    
    res.json({
      message: 'User profile fetched successfully',
      user: userResponse,
      blockedByMe,
      stats: {
        totalBids,
        totalAmountBid,
        averageBidAmount,
        uniqueSongsCount: uniqueMedia.length, // Renamed but keeping field name for frontend compatibility
      },
      topBids,
      mediaWithBids, // Updated to use media terminology
    });

  } catch (error) {
    console.error('Error fetching user profile:', error);
    res.status(500).json({ error: 'Error fetching user profile', details: error.message });
  }
});

// @route   POST /api/users/request-invite
// @desc    Submit a request for an invite code
// @access  Public
router.post('/request-invite', async (req, res) => {
  try {
    const { email, name, reason } = req.body;
    
    if (!email || !name) {
      return res.status(400).json({ error: 'Email and name are required' });
    }
    
    // Check if email already has a pending request
    const existingRequest = await InviteRequest.findOne({ 
      email: email.toLowerCase().trim(),
      status: 'pending'
    });
    
    if (existingRequest) {
      return res.status(400).json({ 
        error: 'You already have a pending invite request. We will review it soon!' 
      });
    }
    
    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({ 
        error: 'An account with this email already exists' 
      });
    }
    
    // Extract IP address
    const ip = req.headers['x-forwarded-for'] || req.connection.remoteAddress;
    
    const inviteRequest = new InviteRequest({
      email: email.toLowerCase().trim(),
      name: name.trim(),
      reason: reason ? reason.trim() : null,
      ipAddress: ip
    });
    
    await inviteRequest.save();
    
    res.status(201).json({
      message: 'Invite request submitted successfully. We will review it and get back to you soon!',
      request: {
        email: inviteRequest.email,
        name: inviteRequest.name,
        status: inviteRequest.status
      }
    });
  } catch (error) {
    console.error('Error submitting invite request:', error);
    res.status(500).json({ error: 'Failed to submit invite request' });
  }
});

// @route   GET /api/users/referrals
// @desc    Get user's referrals (people they invited)
// @access  Private
router.get('/referrals', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const { code } = req.query; // Optional filter by specific invite code
    
    // Build query - find users who used any of this user's invite codes
    let query = {};
    if (code) {
      // Filter by specific code
      query.parentInviteCode = code.toUpperCase();
    } else {
      // Get all active invite codes for this user
      const activeCodes = user.getActiveInviteCodes().map(ic => ic.code);
      // Also include legacy code if it exists
      if (user.personalInviteCode && !activeCodes.includes(user.personalInviteCode)) {
        activeCodes.push(user.personalInviteCode);
      }
      query.parentInviteCode = { $in: activeCodes };
    }
    
    const referrals = await User.find(query)
      .select('username profilePic createdAt homeLocation secondaryLocation uuid parentInviteCode parentInviteCodeId invitedByAmbassador inviteContext creatorProfile.verificationStatus creatorProfile.verifiedAt creatorProfile.artistName creatorProfile.roles creatorProfile.genres')
      .sort({ createdAt: -1 })
      .lean();

    const { attachAffiliateInviteStats } = require('../utils/artistInviteAffiliate');
    const {
      isAmbassadorProgramMember,
      ambassadorClientFields,
      summarizeForInviter,
    } = require('../utils/ambassador');
    const enrichedReferrals = await attachAffiliateInviteStats(user, referrals);
    const ambassador = isAmbassadorProgramMember(user)
      ? ambassadorClientFields(user, (await summarizeForInviter(user)).summary)
      : null;

    // Get invite codes with stats
    const inviteCodes = user.getActiveInviteCodes().map(ic => ({
      code: ic.code,
      label: ic.label || 'Primary',
      isActive: ic.isActive,
      createdAt: ic.createdAt,
      usageCount: ic.usageCount || 0,
      _id: ic._id ? ic._id.toString() : null
    }));
    
    // Add legacy code if it exists and not in array
    if (user.personalInviteCode && !inviteCodes.find(ic => ic.code === user.personalInviteCode)) {
      const legacyCount = referrals.filter(r => r.parentInviteCode === user.personalInviteCode).length;
      inviteCodes.push({
        code: user.personalInviteCode,
        label: 'Primary',
        isActive: true,
        createdAt: user.createdAt || new Date(),
        usageCount: legacyCount,
        _id: null
      });
    }
    
    res.json({
      personalInviteCodes: inviteCodes,
      primaryInviteCode: user.getPrimaryInviteCode(),
      referralCount: referrals.length,
      referrals: enrichedReferrals.map(r => ({
        username: r.username,
        profilePic: r.profilePic,
        joinedAt: r.createdAt,
        location: r.homeLocation || null,
        uuid: r.uuid,
        usedCode: r.parentInviteCode,
        isCreator: r.isCreator,
        creatorVerificationStatus: r.creatorVerificationStatus,
        hasOriginalUpload: r.hasOriginalUpload,
        originalUploadCount: r.originalUploadCount,
        affiliateWindowEndsAt: r.affiliateWindowEndsAt,
        affiliateWindowActive: r.affiliateWindowActive,
        affiliateDaysRemaining: r.affiliateDaysRemaining,
        commissionPence: r.commissionPence,
        invitedByAmbassador: Boolean(r.invitedByAmbassador),
        inviteTag: r.inviteContext?.tag || null,
        invitePlaceLabel: r.inviteContext?.placeLabel || null,
      })),
      ambassador,
    });
  } catch (error) {
    console.error('Error fetching referrals:', error);
    res.status(500).json({ error: 'Failed to fetch referrals' });
  }
});

// @route   POST /api/users/invite-codes
// @desc    Create a new invite code for the current user
// @access  Private
router.post('/invite-codes', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const { label } = req.body;
    
    // Generate unique invite code
    let newCode;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 100;
    
    while (!isUnique && attempts < maxAttempts) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let result = '';
      for (let i = 0; i < 5; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      newCode = result;
      
      // Check if code already exists (in any user's codes)
      const existingUser = await User.findOne({
        $or: [
          { 'personalInviteCodes.code': newCode },
          { personalInviteCode: newCode }
        ]
      });
      
      if (!existingUser) {
        isUnique = true;
      }
      attempts++;
    }
    
    if (!isUnique) {
      return res.status(500).json({ error: 'Failed to generate unique invite code. Please try again.' });
    }
    
    // Add new code to user's array
    if (!user.personalInviteCodes) {
      user.personalInviteCodes = [];
    }
    
    user.personalInviteCodes.push({
      code: newCode,
      isActive: true,
      label: label || null,
      createdAt: new Date(),
      usageCount: 0
    });
    
    await user.save();
    
    const newCodeObj = user.personalInviteCodes[user.personalInviteCodes.length - 1];
    
    res.status(201).json({
      message: 'Invite code created successfully',
      inviteCode: {
        code: newCodeObj.code,
        label: newCodeObj.label || null,
        isActive: newCodeObj.isActive,
        createdAt: newCodeObj.createdAt,
        usageCount: newCodeObj.usageCount,
        _id: newCodeObj._id.toString()
      }
    });
  } catch (error) {
    console.error('Error creating invite code:', error);
    res.status(500).json({ error: 'Failed to create invite code' });
  }
});

// @route   PATCH /api/users/invite-codes/:codeId
// @desc    Update an invite code (activate/deactivate or change label)
// @access  Private
router.patch('/invite-codes/:codeId', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const { codeId } = req.params;
    const { isActive, label } = req.body;
    
    if (!user.personalInviteCodes || user.personalInviteCodes.length === 0) {
      return res.status(404).json({ error: 'No invite codes found' });
    }
    
    const codeIndex = user.personalInviteCodes.findIndex(ic => 
      ic._id && ic._id.toString() === codeId
    );
    
    if (codeIndex === -1) {
      return res.status(404).json({ error: 'Invite code not found' });
    }
    
    // Update fields
    if (typeof isActive === 'boolean') {
      user.personalInviteCodes[codeIndex].isActive = isActive;
    }
    if (label !== undefined) {
      user.personalInviteCodes[codeIndex].label = label;
    }
    
    await user.save();
    
    res.json({
      message: 'Invite code updated successfully',
      inviteCode: {
        code: user.personalInviteCodes[codeIndex].code,
        label: user.personalInviteCodes[codeIndex].label,
        isActive: user.personalInviteCodes[codeIndex].isActive,
        createdAt: user.personalInviteCodes[codeIndex].createdAt,
        usageCount: user.personalInviteCodes[codeIndex].usageCount,
        _id: user.personalInviteCodes[codeIndex]._id.toString()
      }
    });
  } catch (error) {
    console.error('Error updating invite code:', error);
    res.status(500).json({ error: 'Failed to update invite code' });
  }
});

// @route   DELETE /api/users/invite-codes/:codeId
// @desc    Delete an invite code (soft delete by deactivating)
// @access  Private
router.delete('/invite-codes/:codeId', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    const { codeId } = req.params;
    
    if (!user.personalInviteCodes || user.personalInviteCodes.length === 0) {
      return res.status(404).json({ error: 'No invite codes found' });
    }
    
    // Don't allow deleting the last active code
    const activeCodes = user.personalInviteCodes.filter(ic => ic.isActive);
    if (activeCodes.length <= 1) {
      return res.status(400).json({ error: 'Cannot delete your last active invite code' });
    }
    
    const codeIndex = user.personalInviteCodes.findIndex(ic => 
      ic._id && ic._id.toString() === codeId
    );
    
    if (codeIndex === -1) {
      return res.status(404).json({ error: 'Invite code not found' });
    }
    
    // Soft delete by deactivating
    user.personalInviteCodes[codeIndex].isActive = false;
    
    await user.save();
    
    res.json({
      message: 'Invite code deactivated successfully',
      inviteCode: {
        code: user.personalInviteCodes[codeIndex].code,
        label: user.personalInviteCodes[codeIndex].label,
        isActive: false,
        createdAt: user.personalInviteCodes[codeIndex].createdAt,
        usageCount: user.personalInviteCodes[codeIndex].usageCount,
        _id: user.personalInviteCodes[codeIndex]._id.toString()
      }
    });
  } catch (error) {
    console.error('Error deleting invite code:', error);
    res.status(500).json({ error: 'Failed to delete invite code' });
  }
});

// @route   GET /api/users/admin/all
// @desc    Get all users (admin only)
// @access  Private (Admin)
router.get('/admin/all', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { limit = 100, skip = 0, search } = req.query;
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 100);
    const safeSkip = Math.max(parseInt(skip, 10) || 0, 0);
    
    // Build query
    const query = {};
    if (search && String(search).trim()) {
      const searchRegex = { $regex: String(search).trim(), $options: 'i' };
      query.$or = [
        { username: searchRegex },
        { email: searchRegex },
        { 'creatorProfile.artistName': searchRegex }
      ];
    }

    const users = await User.find(query)
      .select('-password') // Exclude passwords
      .select('-passwordResetToken -passwordResetExpires') // Exclude reset tokens
      .select('-emailVerificationToken -emailVerificationExpires') // Exclude verification tokens
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .skip(safeSkip)
      .lean();

    const total = await User.countDocuments(query);

    res.json({
      users,
      total,
      limit: safeLimit,
      skip: safeSkip
    });
  } catch (error) {
    console.error('Error fetching all users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// @route   POST /api/users/admin/replenish-invite-credits
// @desc    Replenish invite credits for a user (admin only)
// @access  Private (Admin)
router.post('/admin/replenish-invite-credits', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, credits } = req.body;
    
    if (!userId || credits === undefined || credits < 0) {
      return res.status(400).json({ error: 'userId and valid credits amount are required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Set or add credits (depending on if we want to set or add)
    // For now, we'll add credits to existing amount
    const currentCredits = targetUser.inviteCredits || 0;
    targetUser.inviteCredits = currentCredits + parseInt(credits);
    await targetUser.save();

    res.json({
      message: `Successfully added ${credits} invite credits to ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        inviteCredits: targetUser.inviteCredits
      }
    });
  } catch (error) {
    console.error('Error replenishing invite credits:', error);
    res.status(500).json({ error: 'Failed to replenish invite credits' });
  }
});

// @route   POST /api/users/admin/top-up-balance
// @desc    Top up user balance (admin only)
// @access  Private (Admin)
router.post('/admin/top-up-balance', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, amount, description } = req.body;
    
    if (!userId || amount === undefined || amount <= 0) {
      return res.status(400).json({ error: 'userId and valid amount (greater than 0) are required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Convert amount from pounds to pence. $inc so a concurrent profile save
    // cannot write an older balance back over this credit.
    const amountPence = Math.round(Number(amount) * 100);
    if (!Number.isFinite(amountPence) || amountPence <= 0) {
      return res.status(400).json({ error: 'userId and valid amount (greater than 0) are required' });
    }

    const updatedUser = await User.findByIdAndUpdate(
      targetUser._id,
      { $inc: { balance: amountPence } },
      { new: true }
    );
    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const balanceAfter = updatedUser.balance || 0;
    const balanceBefore = balanceAfter - amountPence;

    // Record as a top-up (manual) so the signed-in wallet treats it as spendable
    // credit. Older admin credits were stored as adjustments; those still count.
    const WalletTransaction = require('../models/WalletTransaction');
    const transaction = new WalletTransaction({
      userId: updatedUser._id,
      user_uuid: updatedUser.uuid,
      amount: amountPence,
      type: 'topup',
      status: 'completed',
      paymentMethod: 'manual',
      balanceBefore: balanceBefore,
      balanceAfter: balanceAfter,
      description: description || `Admin top-up by ${req.user.username}`,
      username: updatedUser.username,
      metadata: {
        adminUserId: req.user._id.toString(),
        adminUsername: req.user.username,
        reason: description || 'Admin top-up'
      }
    });

    await transaction.save();

    // Create ledger entry
    try {
      const tuneableLedgerService = require('../services/tuneableLedgerService');
      const Bid = require('../models/Bid');
      
      // Calculate user aggregate (sum of all active bids)
      const userBids = await Bid.find({ userId: updatedUser._id, status: 'active' });
      const userAggregatePre = userBids.reduce((sum, bid) => sum + bid.amount, 0);
      
      await tuneableLedgerService.createTopUpEntry({
        userId: updatedUser._id,
        amount: amountPence,
        userBalancePre: balanceBefore,
        userAggregatePre: userAggregatePre,
        userTuneBytesPre: updatedUser.tuneBytes || 0,
        referenceTransactionId: transaction._id,
        metadata: {
          adminUserId: req.user._id.toString(),
          adminUsername: req.user.username,
          description: description || 'Admin top-up',
          paymentMethod: 'manual'
        }
      });
    } catch (ledgerError) {
      console.error('⚠️ Failed to create ledger entry for balance top-up:', ledgerError);
      // Don't fail the transaction if ledger entry fails
    }

    // Log to console for audit
    console.log(`✅ Admin ${req.user.username} topped up balance for ${updatedUser.username}: £${amountPence / 100} (${amountPence} pence). New balance: £${(balanceAfter / 100).toFixed(2)}`);

    res.json({
      message: `Successfully topped up balance by £${(amountPence / 100).toFixed(2)} for ${updatedUser.username}`,
      user: {
        _id: updatedUser._id,
        username: updatedUser.username,
        balance: balanceAfter,
        balancePounds: (balanceAfter / 100).toFixed(2)
      },
      transaction: {
        _id: transaction._id,
        uuid: transaction.uuid,
        amount: transaction.amount,
        amountPounds: (amountPence / 100).toFixed(2)
      }
    });
  } catch (error) {
    console.error('Error topping up balance:', error);
    res.status(500).json({ error: 'Failed to top up balance' });
  }
});

// @route   POST /api/users/admin/revoke-welcome-credit
// @desc    Revoke unspent welcome credit from a user (admin only)
// @access  Private (Admin)
router.post('/admin/revoke-welcome-credit', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, reason } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { revokeUnspentWelcomeCredit, getWelcomeCreditRemaining } = require('../utils/welcomeCreditHelper');
    const remainingBefore = getWelcomeCreditRemaining(targetUser);
    const result = await revokeUnspentWelcomeCredit(targetUser, {
      adminUser: req.user,
      reason: reason || undefined,
    });

    if (!result.revoked) {
      return res.status(400).json({
        error: result.message || 'No unspent welcome credit to revoke',
        welcomeCreditRemainingPence: remainingBefore,
      });
    }

    res.json({
      message: `Revoked £${(result.amountPence / 100).toFixed(2)} welcome credit from ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        balance: targetUser.balance,
        balancePounds: (targetUser.balance / 100).toFixed(2),
        welcomeCreditRemainingPence: targetUser.welcomeCreditRemainingPence || 0,
      },
      revokedAmountPence: result.amountPence,
      revokedAmountPounds: (result.amountPence / 100).toFixed(2),
      remainingBeforePence: result.remainingBefore,
      transaction: result.transaction
        ? {
            _id: result.transaction._id,
            uuid: result.transaction.uuid,
            amount: result.transaction.amount,
          }
        : null,
    });
  } catch (error) {
    console.error('Error revoking welcome credit:', error);
    res.status(500).json({ error: 'Failed to revoke welcome credit' });
  }
});

// @route   POST /api/users/admin/freeze-wallet
// @desc    Freeze tipping/pledges/payouts for suspicious activity (admin only)
// @access  Private (Admin)
router.post('/admin/freeze-wallet', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, reason } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    targetUser.walletFrozenAt = new Date();
    targetUser.walletFrozenReason = reason || 'Suspicious tipping activity';
    targetUser.walletFrozenBy = req.user._id;
    await targetUser.save();

    try {
      const notificationService = require('../services/notificationService');
      await notificationService.createNotification({
        userId: targetUser._id,
        type: 'admin_announcement',
        title: 'Wallet Frozen',
        message: targetUser.walletFrozenReason
          ? `Your wallet has been frozen: ${targetUser.walletFrozenReason}`
          : 'Your wallet has been frozen pending review. Contact support for help.',
        link: '/wallet',
        linkText: 'View Wallet',
        groupKey: `wallet_freeze_${targetUser._id}_${Date.now()}`,
      });
    } catch (notificationError) {
      console.error('Failed to create wallet freeze notification:', notificationError);
    }

    res.json({
      message: `Froze wallet for ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        walletFrozenAt: targetUser.walletFrozenAt,
        walletFrozenReason: targetUser.walletFrozenReason,
      },
    });
  } catch (error) {
    console.error('Error freezing wallet:', error);
    res.status(500).json({ error: 'Failed to freeze wallet' });
  }
});

// @route   POST /api/users/admin/unfreeze-wallet
// @desc    Clear wallet freeze (admin only)
// @access  Private (Admin)
router.post('/admin/unfreeze-wallet', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    targetUser.walletFrozenAt = null;
    targetUser.walletFrozenReason = null;
    targetUser.walletFrozenBy = null;
    await targetUser.save();

    res.json({
      message: `Unfroze wallet for ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        walletFrozenAt: null,
      },
    });
  } catch (error) {
    console.error('Error unfreezing wallet:', error);
    res.status(500).json({ error: 'Failed to unfreeze wallet' });
  }
});

// @route   POST /api/users/admin/hold-payout
// @desc    Manually hold artist payouts (admin only)
// @access  Private (Admin)
router.post('/admin/hold-payout', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, reason } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    targetUser.payoutHeldAt = new Date();
    targetUser.payoutHeldReason = reason || 'Payout under review';
    targetUser.payoutHeldBy = req.user._id;
    await targetUser.save();

    res.json({
      message: `Payout hold placed for ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        payoutHeldAt: targetUser.payoutHeldAt,
        payoutHeldReason: targetUser.payoutHeldReason,
      },
    });
  } catch (error) {
    console.error('Error holding payout:', error);
    res.status(500).json({ error: 'Failed to hold payout' });
  }
});

// @route   POST /api/users/admin/release-payout-hold
// @desc    Clear manual payout hold (admin only)
// @access  Private (Admin)
router.post('/admin/release-payout-hold', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    targetUser.payoutHeldAt = null;
    targetUser.payoutHeldReason = null;
    targetUser.payoutHeldBy = null;
    await targetUser.save();

    res.json({
      message: `Payout hold released for ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        payoutHeldAt: null,
      },
    });
  } catch (error) {
    console.error('Error releasing payout hold:', error);
    res.status(500).json({ error: 'Failed to release payout hold' });
  }
});

// @route   POST /api/users/admin/top-up-tunebytes
// @desc    Top up user tunebytes (admin only)
// @access  Private (Admin)
router.post('/admin/top-up-tunebytes', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { userId, amount, description } = req.body;
    
    if (!userId || amount === undefined || amount <= 0) {
      return res.status(400).json({ error: 'userId and valid amount (greater than 0) are required' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Parse amount as integer
    const tunebytesAmount = Math.round(parseFloat(amount));
    
    // Get current tunebytes
    const tunebytesBefore = targetUser.tuneBytes || 0;
    const tunebytesAfter = tunebytesBefore + tunebytesAmount;

    // Update user tunebytes
    targetUser.tuneBytes = tunebytesAfter;
    await targetUser.save();

    // Create ledger entry for tunebytes top-up
    try {
      const tuneableLedgerService = require('../services/tuneableLedgerService');
      const Bid = require('../models/Bid');
      
      // Calculate user aggregate (sum of all active bids) - for completeness
      const userBids = await Bid.find({ userId: targetUser._id, status: 'active' });
      const userAggregatePre = userBids.reduce((sum, bid) => sum + bid.amount, 0);
      
      await tuneableLedgerService.createTuneBytesTopUpEntry({
        userId: targetUser._id,
        amount: tunebytesAmount,
        userTuneBytesPre: tunebytesBefore,
        userBalancePre: targetUser.balance || 0,
        userAggregatePre: userAggregatePre,
        metadata: {
          adminUserId: req.user._id.toString(),
          adminUsername: req.user.username,
          description: description || 'Admin tunebytes top-up'
        }
      });
    } catch (ledgerError) {
      console.error('⚠️ Failed to create ledger entry for tunebytes top-up:', ledgerError);
      // Don't fail the transaction if ledger entry fails
    }

    // Log to console for audit
    console.log(`✅ Admin ${req.user.username} topped up tunebytes for ${targetUser.username}: ${tunebytesAmount} tunebytes. New balance: ${tunebytesAfter}`);

    res.json({
      message: `Successfully topped up tunebytes by ${tunebytesAmount} for ${targetUser.username}`,
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        tuneBytes: targetUser.tuneBytes
      },
      adjustment: {
        amount: tunebytesAmount,
        before: tunebytesBefore,
        after: tunebytesAfter,
        description: description || `Admin top-up by ${req.user.username}`,
        adminUserId: req.user._id.toString(),
        adminUsername: req.user.username
      }
    });
  } catch (error) {
    console.error('Error topping up tunebytes:', error);
    res.status(500).json({ error: 'Failed to top up tunebytes' });
  }
});

// @route   GET /api/users/admin/invite-requests
// @desc    Get all invite requests (admin only)
// @access  Private (Admin)
router.get('/admin/invite-requests', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { status } = req.query;
    const filter = status ? { status } : {};
    
    const requests = await InviteRequest.find(filter)
      .sort({ createdAt: -1 })
      .lean();
    
    res.json({
      requests,
      count: requests.length
    });
  } catch (error) {
    console.error('Error fetching invite requests:', error);
    res.status(500).json({ error: 'Failed to fetch invite requests' });
  }
});

// @route   PATCH /api/users/admin/invite-requests/:id/approve
// @desc    Approve an invite request and send code (admin only)
// @access  Private (Admin)
router.patch('/admin/invite-requests/:id/approve', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const request = await InviteRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ error: 'Request not found' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: 'Request already processed' });
    }

    // Use the approving admin's personal invite code
    // Fetch the full admin user object to get their personalInviteCode
    const admin = await User.findById(req.user._id);
    if (!admin || !admin.personalInviteCode) {
      return res.status(500).json({ error: 'Admin user or invite code not found' });
    }
    
    const inviteCode = admin.personalInviteCode;
    
    request.status = 'approved';
    request.inviteCode = inviteCode;
    request.approvedBy = req.user._id;
    request.approvedAt = new Date();
    await request.save();

    // Send email with invite code
    try {
      const { sendInviteApprovalEmail } = require('../utils/emailService');
      await sendInviteApprovalEmail(request, inviteCode).catch(err => 
        console.error('Error sending invite approval email:', err)
      );
    } catch (error) {
      console.error('Error setting up invite approval email:', error);
    }
    
    res.json({
      message: 'Invite request approved',
      request,
      inviteCode
    });
  } catch (error) {
    console.error('Error approving invite request:', error);
    res.status(500).json({ error: 'Failed to approve invite request' });
  }
});

// @route   PATCH /api/users/admin/invite-requests/:id/reject
// @desc    Reject an invite request (admin only)
// @access  Private (Admin)
router.patch('/admin/invite-requests/:id/reject', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { reason } = req.body;
    const request = await InviteRequest.findById(req.params.id);
    
    if (!request) {
      return res.status(404).json({ error: 'Request not found' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: 'Request already processed' });
    }

    request.status = 'rejected';
    request.rejectedReason = reason || null;
    await request.save();

    // Send email notification
    try {
      const { sendInviteRejectionEmail } = require('../utils/emailService');
      await sendInviteRejectionEmail(request, reason || null).catch(err => 
        console.error('Error sending invite rejection email:', err)
      );
    } catch (error) {
      console.error('Error setting up invite rejection email:', error);
    }

    res.json({
      message: 'Invite request rejected',
      request
    });
  } catch (error) {
    console.error('Error rejecting invite request:', error);
    res.status(500).json({ error: 'Failed to reject invite request' });
  }
});

// @route   GET /api/users/admin/spotify-import-requests
// @desc    List Spotify import allowlist requests
// @access  Private (Admin)
router.get('/admin/spotify-import-requests', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status } = req.query;
    const filter = status ? { status } : {};
    const requests = await SpotifyImportRequest.find(filter)
      .sort({ createdAt: -1 })
      .populate('userId', 'username email')
      .lean();
    res.json({ requests, count: requests.length });
  } catch (error) {
    console.error('Error fetching Spotify import requests:', error);
    res.status(500).json({ error: 'Failed to fetch Spotify import requests' });
  }
});

// @route   PATCH /api/users/admin/spotify-import-requests/:id/allowlist
// @desc    Mark a Spotify import request as added to the developer allowlist
// @access  Private (Admin)
router.patch('/admin/spotify-import-requests/:id/allowlist', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const request = await SpotifyImportRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    request.status = 'allowlisted';
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    request.rejectedReason = null;
    await request.save();
    res.json({ message: 'Marked allowlisted — user can now connect Spotify', request });
  } catch (error) {
    console.error('Error allowlisting Spotify import request:', error);
    res.status(500).json({ error: 'Failed to update request' });
  }
});

// @route   PATCH /api/users/admin/spotify-import-requests/:id/reject
router.patch('/admin/spotify-import-requests/:id/reject', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const request = await SpotifyImportRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    request.status = 'rejected';
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    request.rejectedReason = req.body?.reason || null;
    await request.save();
    res.json({ message: 'Spotify import request rejected', request });
  } catch (error) {
    console.error('Error rejecting Spotify import request:', error);
    res.status(500).json({ error: 'Failed to reject request' });
  }
});

// @route   GET /api/users/:userId/tag-rankings
// @desc    Get tag rankings for a specific user (their top tags by bid aggregate)
// @access  Public
router.get('/:userId/tag-rankings', async (req, res) => {
  try {
    const { userId } = req.params;
    const { limit = 20, refresh = false } = req.query;

    console.log('🏷️ User tag rankings request for:', userId, refresh ? '(force refresh)' : '');

    // Resolve user ID (handle both UUID and ObjectId)
    const User = require('../models/User');
    const mongoose = require('mongoose');
    const tagRankingsService = require('../services/tagRankingsService');
    
    const user = await User.findByIdentifier(userId, { select: '_id tagRankings tagRankingsUpdatedAt' });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    const actualUserId = user._id;

    // Check if we have cached rankings and they're recent (unless forcing refresh)
    const hasCachedRankings = user.tagRankings && user.tagRankings.length > 0;
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const isStale = !user.tagRankingsUpdatedAt || user.tagRankingsUpdatedAt < oneHourAgo;
    
    let tagRankings = [];

    if (hasCachedRankings && !refresh && !isStale) {
      // Use cached rankings
      tagRankings = user.tagRankings || [];
      console.log(`✅ Using cached tag rankings (${tagRankings.length} tags, updated ${user.tagRankingsUpdatedAt})`);
    } else {
      // Calculate and update tag rankings
      console.log(`🔄 Calculating tag rankings ${hasCachedRankings ? '(stale cache)' : '(no cache)'}`);
      tagRankings = await tagRankingsService.calculateAndUpdateUserTagRankings(
        actualUserId, 
        parseInt(limit), 
        refresh === 'true' || refresh === true
      );
    }

    // Limit results to requested limit
    const limitedRankings = tagRankings.slice(0, parseInt(limit));

    console.log('✅ Returning', limitedRankings.length, 'tag rankings');

    res.json({
      tagRankings: limitedRankings,
      totalTags: tagRankings.length,
      cached: hasCachedRankings && !refresh && !isStale,
      lastUpdated: user.tagRankingsUpdatedAt
    });
  } catch (error) {
    console.error('Error fetching user tag rankings:', error);
    res.status(500).json({ error: 'Failed to fetch tag rankings', details: error.message });
  }
});

// @route   GET /api/users/:userId/champion-titles
// @desc    Tip-based #1–#3 champion titles (tags, media, places) for a user profile
// @access  Public
router.get('/:userId/champion-titles', async (req, res) => {
  try {
    const { userId } = req.params;
    const { mediaLimit, checkMediaLimit, locationPlaceId, tagLimit, checkTagLimit, badgeLimit } = req.query;

    const { getUserChampionTitles } = require('../services/mediaChampionsService');
    const result = await getUserChampionTitles(userId, {
      mediaLimit,
      checkMediaLimit,
      locationPlaceId,
      tagLimit,
      checkTagLimit,
      badgeLimit,
    });

    if (!result) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(result);
  } catch (error) {
    console.error('Error fetching user champion titles:', error);
    res.status(500).json({ error: 'Failed to fetch champion titles' });
  }
});

// @route   GET /api/users/:userId/tunebytes-tag-rankings
// @desc    Get TuneBytes-based discovery tag rankings (champion badges) for a user
// @access  Public
router.get('/:userId/tunebytes-tag-rankings', async (req, res) => {
  try {
    const { userId } = req.params;
    const { limit = 5, refresh = false } = req.query;
    const User = require('../models/User');
    const mongoose = require('mongoose');
    const tuneBytesTagRankingsService = require('../services/tuneBytesTagRankingsService');

    const user = await User.findByIdentifier(userId, { select: '_id' });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const tuneBytesTagRankings =
      await tuneBytesTagRankingsService.calculateAndUpdateUserTuneBytesTagRankings(
        user._id,
        parseInt(limit, 10) || 5,
        refresh === 'true' || refresh === true
      );

    res.json({
      tuneBytesTagRankings: (tuneBytesTagRankings || []).slice(0, parseInt(limit, 10) || 5),
    });
  } catch (error) {
    console.error('Error fetching TuneBytes tag rankings:', error);
    res.status(500).json({
      error: 'Failed to fetch TuneBytes tag rankings',
      details: error.message,
    });
  }
});
// ========================================
// TUNEBYTES ROUTES
// ========================================

// @route   GET /api/users/:userId/tunebytes
// @desc    Get user's TuneBytes statistics and history
// @access  Private
router.get('/:userId/tunebytes', authMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    const requestingUserId = req.user._id;

    const targetUser = await User.findByIdentifier(userId, { select: '_id' });
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Users can only view their own TuneBytes data
    if (targetUser._id.toString() !== requestingUserId.toString()) {
      return res.status(403).json({ error: 'You can only view your own TuneBytes data' });
    }

    const tuneBytesService = require('../services/tuneBytesService');
    const stats = await tuneBytesService.getUserTuneBytesStats(targetUser._id);

    res.json({
      success: true,
      stats
    });

  } catch (error) {
    console.error('Error fetching user TuneBytes stats:', error);
    res.status(500).json({ error: 'Failed to fetch TuneBytes statistics' });
  }
});

// @route   GET /api/users/:userId/tunebytes/history
// @desc    Get user's TuneBytes transaction history
// @access  Private
router.get('/:userId/tunebytes/history', authMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    const requestingUserId = req.user._id;
    const { limit = 50, offset = 0 } = req.query;

    const targetUser = await User.findByIdentifier(userId, { select: '_id' });
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Users can only view their own TuneBytes data
    if (targetUser._id.toString() !== requestingUserId.toString()) {
      return res.status(403).json({ error: 'You can only view your own TuneBytes data' });
    }

    const TuneBytesTransaction = require('../models/TuneBytesTransaction');
    const transactions = await TuneBytesTransaction.find({ 
      userId: targetUser._id,
      status: 'confirmed'
    })
    .populate('mediaId', 'title artist coverArt uuid contentForm')
    .populate('bidId', 'amount createdAt')
    .sort({ createdAt: -1 })
    .skip(parseInt(offset))
    .limit(parseInt(limit));

    const totalCount = await TuneBytesTransaction.countDocuments({ 
      userId: targetUser._id,
      status: 'confirmed'
    });

    res.json({
      success: true,
      transactions,
      pagination: {
        total: totalCount,
        limit: parseInt(limit),
        offset: parseInt(offset),
        hasMore: (parseInt(offset) + parseInt(limit)) < totalCount
      }
    });

  } catch (error) {
    console.error('Error fetching TuneBytes history:', error);
    res.status(500).json({ error: 'Failed to fetch TuneBytes history' });
  }
});

// @route   POST /api/users/:userId/tunebytes/recalculate
// @desc    Recalculate TuneBytes for a specific media item
// @access  Private (Admin only)
router.post('/:userId/tunebytes/recalculate', authMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    const { mediaId } = req.body;
    const requestingUserId = req.user._id;

    // Check if user is admin
    const User = require('../models/User');
    const requestingUser = await User.findById(requestingUserId);
    if (!requestingUser.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    if (!mediaId) {
      return res.status(400).json({ error: 'mediaId is required' });
    }

    const tuneBytesService = require('../services/tuneBytesService');
    const result = await tuneBytesService.recalculateTuneBytesForMedia(mediaId);

    res.json({
      success: true,
      message: 'TuneBytes recalculated successfully',
      result
    });

  } catch (error) {
    console.error('Error recalculating TuneBytes:', error);
    res.status(500).json({ error: 'Failed to recalculate TuneBytes' });
  }
});

// Get user's collective memberships
// @route   GET /api/users/me/collective-memberships
// @desc    Get collectives where user is a member
// @access  Private
router.get('/me/collective-memberships', authMiddleware, async (req, res) => {
  try {
    const Collective = require('../models/Collective');
    const { ensureCollectiveFounderRankings } = require('../services/collectiveRankingService');
    const userId = req.user._id;

    try {
      await ensureCollectiveFounderRankings();
    } catch (rankingError) {
      console.error('Error preparing collective founder rankings:', rankingError);
    }
    
    // Find collectives where user is a member (and hasn't left)
    const collectives = await Collective.find({
      isActive: { $ne: false },
      'members.userId': userId,
      'members.leftAt': { $exists: false } // Only active members
    })
    .select('name slug profilePicture verificationStatus stats members')
    .lean();
    
    // Format collectives with member role information and stats
    const formattedCollectives = collectives.map(collective => {
      const memberInfo = collective.members.find(
        m => m.userId.toString() === userId.toString() && !m.leftAt
      );
      return {
        _id: collective._id,
        name: collective.name,
        slug: collective.slug,
        profilePicture: collective.profilePicture,
        verificationStatus: collective.verificationStatus,
        role: memberInfo?.role || 'member', // 'founder', 'member', 'admin'
        instrument: memberInfo?.instrument || null,
        joinedAt: memberInfo?.joinedAt || null,
        verified: memberInfo?.verified || false,
        memberCount: collective.stats?.memberCount || 0,
        releaseCount: collective.stats?.releaseCount || 0,
        globalCollectiveAggregate: collective.stats?.globalCollectiveAggregate || 0,
        founderTipAggregate: collective.stats?.founderTipAggregate || 0,
        rankingAggregate: collective.stats?.rankingAggregate || 0
      };
    });
    
    res.json({
      collectives: formattedCollectives
    });
  } catch (error) {
    console.error('Error fetching collective memberships:', error);
    res.status(500).json({
      error: 'Error fetching collective memberships',
      details: error.message
    });
  }
});

// Get user's label affiliations
router.get('/me/labels', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .populate({
        path: 'labelAffiliations.labelId',
        select: 'name slug logo verificationStatus stats.artistCount stats.releaseCount stats.globalLabelAggregate'
      })
      .select('labelAffiliations');
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Filter to only active affiliations
    const activeAffiliations = (user.labelAffiliations || []).filter(
      (affiliation) => affiliation.status === 'active'
    );

    // Format the response
    const formattedAffiliations = activeAffiliations.map((affiliation) => ({
      labelId: affiliation.labelId?._id || affiliation.labelId,
      role: affiliation.role,
      status: affiliation.status,
      joinedAt: affiliation.joinedAt,
      label: affiliation.labelId ? {
        _id: affiliation.labelId._id,
        name: affiliation.labelId.name,
        slug: affiliation.labelId.slug,
        profilePicture: affiliation.labelId.profilePicture,
        verificationStatus: affiliation.labelId.verificationStatus,
        stats: affiliation.labelId.stats
      } : null
    }));

    res.json({
      labelAffiliations: formattedAffiliations,
      count: formattedAffiliations.length
    });
  } catch (error) {
    console.error('Error fetching user label affiliations:', error);
    res.status(500).json({ error: 'Failed to fetch label affiliations', details: error.message });
  }
});

// Admin: Get all vetoed bids
router.get('/admin/bids/vetoed', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const Bid = require('../models/Bid');
    const { page = 1, limit = 50, sortBy = 'vetoedAt', sortOrder = 'desc' } = req.query;

    // Build query
    const query = { status: 'vetoed' };

    // Build sort object
    const sort = {};
    if (sortBy === 'vetoedAt') {
      sort.vetoedAt = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'createdAt') {
      sort.createdAt = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'amount') {
      sort.amount = sortOrder === 'desc' ? -1 : 1;
    } else {
      sort.vetoedAt = -1; // Default sort
    }

    // Fetch vetoed bids with populated references
    const bids = await Bid.find(query)
      .populate('userId', 'username profilePic uuid')
      .populate('mediaId', 'title artist coverArt _id')
      .populate('partyId', 'name type')
      .populate('vetoedBy', 'username uuid')
      .sort(sort)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await Bid.countDocuments(query);
    const { mediaLabelFromBid } = require('../utils/mediaDisplayLabel');

    // Format response
    const formattedBids = bids.map(bid => {
      const label = mediaLabelFromBid(bid);
      return {
      _id: bid._id,
      uuid: bid.uuid,
      amount: bid.amount, // In pence
      createdAt: bid.createdAt,
      vetoedAt: bid.vetoedAt,
      vetoedReason: bid.vetoedReason,
      user: {
        _id: bid.userId?._id || bid.userId,
        username: bid.username || bid.userId?.username || 'Unknown',
        profilePic: bid.userId?.profilePic,
        uuid: bid.userId?.uuid || bid.user_uuid
      },
      media: {
        _id: label._id,
        title: label.title,
        artist: label.artist,
        artists: label.artists,
        coverArt: label.coverArt
      },
      party: {
        _id: bid.partyId?._id || bid.partyId,
        name: bid.partyName || bid.partyId?.name || 'Unknown',
        type: bid.partyType || bid.partyId?.type || 'unknown'
      },
      vetoedBy: bid.vetoedBy ? {
        _id: bid.vetoedBy._id,
        username: bid.vetoedBy.username,
        uuid: bid.vetoedBy.uuid
      } : null,
      bidScope: bid.bidScope || 'party'
    };
    });

    res.json({
      bids: formattedBids,
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('Error fetching vetoed bids:', error);
    res.status(500).json({ error: 'Failed to fetch vetoed bids', details: error.message });
  }
});

// Admin: Get all vetoes (global media vetoes, party media vetoes, and bid vetoes)
router.get('/admin/vetoes', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const Media = require('../models/Media');
    const Party = require('../models/Party');
    const Bid = require('../models/Bid');
    const { 
      page = 1, 
      limit = 50, 
      type = 'all', // 'all', 'global', 'party', 'bid'
      sortBy = 'vetoedAt', 
      sortOrder = 'desc' 
    } = req.query;

    const results = {
      globalVetoes: [],
      partyVetoes: [],
      bidVetoes: [],
      total: 0
    };

    // Fetch global vetoes (Media with status: 'vetoed')
    if (type === 'all' || type === 'global') {
      const globalMedia = await Media.find({ status: 'vetoed' })
        .populate('vetoedBy', 'username uuid')
        .populate('artist', 'name')
        .sort({ vetoedAt: sortOrder === 'desc' ? -1 : 1 })
        .lean();

      results.globalVetoes = globalMedia.map(media => ({
        _id: media._id,
        uuid: media.uuid,
        type: 'global',
        media: {
          _id: media._id,
          uuid: media.uuid,
          title: media.title,
          artist: Array.isArray(media.artist) && media.artist.length > 0 ? media.artist[0].name : 'Unknown',
          coverArt: media.coverArt
        },
        vetoedAt: media.vetoedAt,
        vetoedBy: media.vetoedBy ? {
          _id: media.vetoedBy._id,
          username: media.vetoedBy.username,
          uuid: media.vetoedBy.uuid
        } : null,
        vetoedReason: media.vetoedReason,
        party: null // Global vetoes don't have a party
      }));
    }

    // Fetch party vetoes (Party.media[] entries with status: 'vetoed')
    if (type === 'all' || type === 'party') {
      const parties = await Party.find({ 'media.status': 'vetoed' })
        .populate('media.mediaId', 'title artist coverArt uuid')
        .populate('media.vetoedBy', 'username uuid')
        .populate('host', 'username uuid')
        .lean();

      const partyVetoes = [];
      parties.forEach(party => {
        party.media.forEach(mediaEntry => {
          if (mediaEntry.status === 'vetoed') {
            partyVetoes.push({
              _id: `${party._id}-${mediaEntry.mediaId?._id || mediaEntry.mediaId}`,
              type: 'party',
              media: {
                _id: mediaEntry.mediaId?._id || mediaEntry.mediaId,
                uuid: mediaEntry.mediaId?.uuid || mediaEntry.media_uuid,
                title: mediaEntry.mediaId?.title || 'Unknown',
                artist: Array.isArray(mediaEntry.mediaId?.artist) && mediaEntry.mediaId.artist.length > 0 
                  ? mediaEntry.mediaId.artist[0].name 
                  : 'Unknown',
                coverArt: mediaEntry.mediaId?.coverArt
              },
              party: {
                _id: party._id,
                uuid: party.uuid,
                name: party.name,
                type: party.type
              },
              vetoedAt: mediaEntry.vetoedAt,
              vetoedBy: mediaEntry.vetoedBy ? {
                _id: mediaEntry.vetoedBy._id,
                username: mediaEntry.vetoedBy.username,
                uuid: mediaEntry.vetoedBy.uuid
              } : null,
              vetoedReason: null // Party vetoes don't store reason in media entry
            });
          }
        });
      });

      // Sort party vetoes
      partyVetoes.sort((a, b) => {
        const aTime = a.vetoedAt ? new Date(a.vetoedAt).getTime() : 0;
        const bTime = b.vetoedAt ? new Date(b.vetoedAt).getTime() : 0;
        return sortOrder === 'desc' ? bTime - aTime : aTime - bTime;
      });

      results.partyVetoes = partyVetoes;
    }

    // Fetch bid vetoes (Bid with status: 'vetoed')
    if (type === 'all' || type === 'bid') {
      const bidQuery = { status: 'vetoed' };
      const bidSort = {};
      
      if (sortBy === 'vetoedAt') {
        bidSort.vetoedAt = sortOrder === 'desc' ? -1 : 1;
      } else {
        bidSort.vetoedAt = -1;
      }

      const vetoedBids = await Bid.find(bidQuery)
        .populate('userId', 'username profilePic uuid')
        .populate('mediaId', 'title artist coverArt _id uuid')
        .populate('partyId', 'name type uuid')
        .populate('vetoedBy', 'username uuid')
        .sort(bidSort)
        .limit(parseInt(limit))
        .skip((parseInt(page) - 1) * parseInt(limit))
        .lean();

      const { mediaLabelFromBid } = require('../utils/mediaDisplayLabel');
      results.bidVetoes = vetoedBids.map(bid => {
        const label = mediaLabelFromBid(bid);
        return {
        _id: bid._id,
        uuid: bid.uuid,
        type: 'bid',
        media: {
          _id: label._id,
          uuid: label.uuid,
          title: label.title,
          artist: label.artist,
          artists: label.artists,
          coverArt: label.coverArt
        },
        party: {
          _id: bid.partyId?._id || bid.partyId,
          uuid: bid.partyId?.uuid || bid.party_uuid,
          name: bid.partyName || bid.partyId?.name || 'Unknown',
          type: bid.partyType || bid.partyId?.type || 'unknown'
        },
        user: {
          _id: bid.userId?._id || bid.userId,
          username: bid.username || bid.userId?.username || 'Unknown',
          uuid: bid.userId?.uuid || bid.user_uuid
        },
        amount: bid.amount, // In pence
        vetoedAt: bid.vetoedAt,
        vetoedBy: bid.vetoedBy ? {
          _id: bid.vetoedBy._id,
          username: bid.vetoedBy.username,
          uuid: bid.vetoedBy.uuid
        } : null,
        vetoedReason: bid.vetoedReason,
        bidScope: bid.bidScope || 'party'
      };
      });
    }

    // Combine all vetoes and sort
    const allVetoes = [
      ...results.globalVetoes,
      ...results.partyVetoes,
      ...results.bidVetoes
    ].sort((a, b) => {
      const aTime = a.vetoedAt ? new Date(a.vetoedAt).getTime() : 0;
      const bTime = b.vetoedAt ? new Date(b.vetoedAt).getTime() : 0;
      return sortOrder === 'desc' ? bTime - aTime : aTime - bTime;
    });

    // Apply pagination if type is 'all'
    const startIndex = (parseInt(page) - 1) * parseInt(limit);
    const endIndex = startIndex + parseInt(limit);
    const paginatedVetoes = type === 'all' 
      ? allVetoes.slice(startIndex, endIndex)
      : allVetoes;

    results.total = allVetoes.length;

    res.json({
      vetoes: paginatedVetoes,
      summary: {
        global: results.globalVetoes.length,
        party: results.partyVetoes.length,
        bid: results.bidVetoes.length,
        total: results.total
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: results.total,
        totalPages: Math.ceil(results.total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching vetoes:', error);
    res.status(500).json({ error: 'Failed to fetch vetoes', details: error.message });
  }
});

// Admin: Get all bids with filtering, sorting, and pagination
router.get('/admin/bids', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const Bid = require('../models/Bid');
    const mongoose = require('mongoose');
    const {
      page = 1,
      limit = 50,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      status,
      userId,
      partyId,
      mediaId,
      search,
      bidScope,
      dateFrom,
      dateTo
    } = req.query;

    // Build query
    const query = {};

    // Status filter
    if (status && ['active', 'vetoed', 'refunded'].includes(status)) {
      query.status = status;
    }

    // User filter
    if (userId) {
      if (mongoose.isValidObjectId(userId)) {
        query.userId = userId;
      } else {
        // Search by username (denormalized field)
        query.username = new RegExp(userId, 'i');
      }
    }

    // Party filter
    if (partyId && mongoose.isValidObjectId(partyId)) {
      query.partyId = partyId;
    }

    // Media filter
    if (mediaId && mongoose.isValidObjectId(mediaId)) {
      query.mediaId = mediaId;
    }

    // Bid scope filter
    if (bidScope && ['party', 'global'].includes(bidScope)) {
      query.bidScope = bidScope;
    }

    // Search filter (searches username, media title, party name)
    if (search && search.trim().length > 0) {
      const searchRegex = new RegExp(search.trim(), 'i');
      query.$or = [
        { username: searchRegex },
        { mediaTitle: searchRegex },
        { mediaArtist: searchRegex },
        { partyName: searchRegex }
      ];
    }

    // Date range filter
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) {
        query.createdAt.$gte = new Date(dateFrom);
      }
      if (dateTo) {
        query.createdAt.$lte = new Date(dateTo);
      }
    }

    // Build sort object
    const sort = {};
    const validSortFields = ['createdAt', 'amount', 'vetoedAt', 'username', 'mediaTitle', 'partyName'];
    const sortField = validSortFields.includes(sortBy) ? sortBy : 'createdAt';
    sort[sortField] = sortOrder === 'asc' ? 1 : -1;

    // Fetch bids with populated references
    const bids = await Bid.find(query)
      .populate('userId', 'username profilePic uuid')
      .populate('mediaId', 'title artist coverArt _id')
      .populate('partyId', 'name type')
      .populate('vetoedBy', 'username uuid')
      .sort(sort)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await Bid.countDocuments(query);
    const { mediaLabelFromBid } = require('../utils/mediaDisplayLabel');

    // Format response
    const formattedBids = bids.map(bid => {
      const label = mediaLabelFromBid(bid);
      return {
      _id: bid._id,
      uuid: bid.uuid,
      amount: bid.amount, // In pence
      status: bid.status,
      createdAt: bid.createdAt,
      vetoedAt: bid.vetoedAt,
      vetoedReason: bid.vetoedReason,
      isInitialBid: bid.isInitialBid,
      queuePosition: bid.queuePosition,
      queueSize: bid.queueSize,
      platform: bid.platform,
      partyType: bid.partyType,
      bidScope: bid.bidScope || 'party',
      user: {
        _id: bid.userId?._id || bid.userId,
        username: bid.username || bid.userId?.username || 'Unknown',
        profilePic: bid.userId?.profilePic,
        uuid: bid.userId?.uuid || bid.user_uuid
      },
      media: {
        _id: label._id,
        title: label.title,
        artist: label.artist,
        artists: label.artists,
        coverArt: label.coverArt
      },
      party: {
        _id: bid.partyId?._id || bid.partyId,
        name: bid.partyName || bid.partyId?.name || 'Unknown',
        type: bid.partyType || bid.partyId?.type || 'unknown'
      },
      vetoedBy: bid.vetoedBy ? {
        _id: bid.vetoedBy._id,
        username: bid.vetoedBy.username,
        uuid: bid.vetoedBy.uuid
      } : null,
      adjustmentCount: Array.isArray(bid.amountAdjustments) ? bid.amountAdjustments.length : 0,
      lastAdjustment: Array.isArray(bid.amountAdjustments) && bid.amountAdjustments.length
        ? bid.amountAdjustments[bid.amountAdjustments.length - 1]
        : null
    };
    });

    res.json({
      bids: formattedBids,
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('Error fetching bids:', error);
    res.status(500).json({ error: 'Failed to fetch bids', details: error.message });
  }
});

// Admin: Change the amount of an active tip without deleting it.
// Location, tipper, and the original TIP ledger row stay as they are.
router.post('/admin/bids/:bidId/amount', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { adjustBidAmount } = require('../services/bidAmountAdjustmentService');
    const { amountPence, reason } = req.body || {};
    const result = await adjustBidAmount({
      bidId: req.params.bidId,
      newAmountPence: amountPence,
      reason,
      adminUser: req.user,
    });

    const direction = result.deltaPence > 0 ? 'increased' : 'reduced';
    res.json({
      message: `Tip ${direction} from £${(result.previousAmountPence / 100).toFixed(2)} to £${(result.amountPence / 100).toFixed(2)}.`,
      bid: {
        _id: result.bid._id,
        uuid: result.bid.uuid,
        amount: result.bid.amount,
        previousAmount: result.previousAmountPence,
        status: result.bid.status,
      },
      deltaPence: result.deltaPence,
      walletDeltaPence: result.walletDeltaPence,
      ledgerId: result.ledgerId,
      escrowTouched: result.escrowTouched,
      tipper: result.tipper,
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) {
      console.error('Error adjusting bid amount:', error);
    }
    res.status(status).json({
      error: error.message || 'Failed to adjust tip amount',
      code: error.code,
      ...(error.details || {}),
    });
  }
});

// Admin: Veto a single bid
router.post('/admin/bids/:bidId/veto', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const Bid = require('../models/Bid');
    const User = require('../models/User');
    const mongoose = require('mongoose');
    const { bidId } = req.params;
    const { reason } = req.body || {};

    if (!mongoose.isValidObjectId(bidId)) {
      return res.status(400).json({ error: 'Invalid bid ID format' });
    }

    // Find the bid
    const bid = await Bid.findById(bidId).populate('userId', 'balance uuid username');
    
    if (!bid) {
      return res.status(404).json({ error: 'Bid not found' });
    }

    // Check if bid is already vetoed or refunded
    if (bid.status !== 'active') {
      return res.status(400).json({ 
        error: `Bid is already ${bid.status}`,
        currentStatus: bid.status
      });
    }

    // Refund the user's balance
    const user = bid.userId;
    if (!user) {
      return res.status(404).json({ error: 'User associated with bid not found' });
    }

    // Get media and party info for ledger entry
    const Media = require('../models/Media');
    const Party = require('../models/Party');
    const media = await Media.findById(bid.mediaId);
    const party = bid.partyId ? await Party.findById(bid.partyId).select('name type') : null;

    if (!media) {
      return res.status(404).json({ error: 'Media associated with bid not found' });
    }

    // Capture PRE balances BEFORE updating
    const userBalancePre = user.balance || 0;

    // Calculate user aggregate PRE (sum of all active bids BEFORE refund)
    const userBidsPre = await Bid.find({
      userId: user._id,
      status: 'active'
    }).lean();
    const userAggregatePre = userBidsPre.reduce((sum, b) => sum + (b.amount || 0), 0);

    // Calculate media aggregate PRE
    const mediaAggregatePre = media.globalMediaAggregate || 0;

    // Create ledger entry BEFORE balance update
    try {
      const tuneableLedgerService = require('../services/tuneableLedgerService');
      await tuneableLedgerService.createRefundEntry({
        userId: user._id,
        mediaId: media._id,
        partyId: bid.partyId || null,
        bidId: bid._id,
        amount: bid.amount,
        userBalancePre,
        userAggregatePre,
        mediaAggregatePre,
        referenceTransactionId: null,
        metadata: {
          reason: reason || 'Bid vetoed by admin',
          vetoedBy: req.user._id.toString()
        }
      });
      console.log(`✅ Ledger entry created for vetoed bid ${bidId}`);
    } catch (ledgerError) {
      console.error('❌ Failed to create ledger entry for vetoed bid:', ledgerError);
      console.error('Ledger error details:', {
        bidId: bid._id,
        userId: user._id,
        mediaId: media._id,
        error: ledgerError.message,
        stack: ledgerError.stack
      });
      // Continue with refund even if ledger entry fails
    }

    // Refund the bid amount (balance is stored in pence) - AFTER ledger entry
    // Restore welcome credit portion if this tip used promo funds
    const { balanceRefundInc } = require('../utils/welcomeCreditHelper');
    await User.findByIdAndUpdate(user._id, {
      $inc: balanceRefundInc(bid.amount, bid.welcomeCreditAppliedPence || 0)
    });

    console.log(`💰 Refunding £${(bid.amount / 100).toFixed(2)} to user ${user.username} for vetoed bid ${bidId}`);

    // Update bid status to vetoed
    bid.status = 'vetoed';
    bid.vetoedBy = req.user._id;
    bid.vetoedReason = reason || null;
    bid.vetoedAt = new Date();
    await bid.save();

    try {
      const artistEscrowService = require('../services/artistEscrowService');
      await artistEscrowService.reverseEscrowForBid(bid, bid.amount);
    } catch (escrowError) {
      console.error('Error reversing escrow for vetoed bid:', escrowError);
    }

    try {
      const tuneBytesService = require('../services/tuneBytesService');
      tuneBytesService.scheduleRecalculateForMedia(bid.mediaId);
    } catch (tuneBytesError) {
      console.error('Failed to schedule TuneBytes recalc after veto:', tuneBytesError);
    }

    res.json({
      message: 'Bid vetoed successfully',
      bid: {
        _id: bid._id,
        uuid: bid.uuid,
        amount: bid.amount,
        status: bid.status,
        vetoedAt: bid.vetoedAt,
        vetoedReason: bid.vetoedReason
      },
      refundedAmount: bid.amount,
      refundedTo: {
        userId: user._id,
        username: user.username
      }
    });
  } catch (error) {
    console.error('Error vetoing bid:', error);
    res.status(500).json({ error: 'Failed to veto bid', details: error.message });
  }
});

// Search users by username, email, or artist name (authenticated users only)
router.get('/search', authMiddleware, async (req, res) => {
  try {
    const { search, limit = 10 } = req.query;
    
    if (!search || search.trim().length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters' });
    }
    
    const searchRegex = new RegExp(search.trim(), 'i');
    const blockedIds = [...(await getBlockedUserIds(req.user._id))];
    const users = await User.find({
      $or: [
        { username: searchRegex },
        { email: searchRegex },
        { 'creatorProfile.artistName': searchRegex }
      ],
      isActive: true,
      ...(blockedIds.length ? { _id: { $nin: blockedIds } } : {}),
    })
    .select('_id username profilePic uuid creatorProfile.artistName')
    .limit(parseInt(limit))
    .lean();
    
    // Format response - include artistName if available, but don't expose email
    const formattedUsers = users.map(user => ({
      _id: user._id,
      id: user._id,
      username: user.username,
      profilePic: user.profilePic,
      uuid: user.uuid,
      artistName: user.creatorProfile?.artistName || null
    }));
    
    res.json({ users: formattedUsers });
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({ error: 'Failed to search users', details: error.message });
  }
});

// ============================================
// USER WARNINGS SYSTEM
// ============================================

// Get user's warnings (authenticated users can see their own, admins can see any)
router.get('/warnings', authMiddleware, async (req, res) => {
  try {
    const userId = req.query.userId || req.user._id;
    const isAdmin = req.user.role && req.user.role.includes('admin');
    
    // Users can only see their own warnings unless they're admin
    if (userId !== req.user._id.toString() && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    
    const user = await User.findById(userId).select('warnings warningCount finalWarningCount');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Filter out expired warnings
    const now = new Date();
    const activeWarnings = user.warnings.filter(warning => {
      return !warning.expiresAt || warning.expiresAt > now;
    });
    
    // ✅ Recalculate warning counts to ensure accuracy (only count non-expired)
    const activeWarningCount = activeWarnings.filter(w => 
      w.type === 'warning' || w.type === 'final_warning' || w.type === 'suspension_notice'
    ).length;
    const activeFinalWarningCount = activeWarnings.filter(w => w.type === 'final_warning').length;
    
    // Update stored counts if they differ (for consistency)
    if (user.warningCount !== activeWarningCount || user.finalWarningCount !== activeFinalWarningCount) {
      user.warningCount = activeWarningCount;
      user.finalWarningCount = activeFinalWarningCount;
      await user.save();
    }
    
    // Populate issuedBy field
    await User.populate(activeWarnings, { path: 'issuedBy', select: 'username _id' });
    
    res.json({
      warnings: activeWarnings,
      warningCount: activeWarningCount, // Use recalculated count
      finalWarningCount: activeFinalWarningCount, // Use recalculated count
      hasUnacknowledged: activeWarnings.some(w => !w.acknowledgedAt)
    });
  } catch (error) {
    console.error('Error fetching warnings:', error);
    res.status(500).json({ error: 'Failed to fetch warnings', details: error.message });
  }
});

// Acknowledge a warning (mark as read)
// ✅ Improved: Uses issuedAt timestamp as identifier for more robust matching
router.post('/warnings/:warningIndex/acknowledge', authMiddleware, async (req, res) => {
  try {
    const { warningIndex } = req.params;
    const userId = req.user._id;
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // ✅ Filter to only active (non-expired) warnings for index matching
    const now = new Date();
    const activeWarnings = user.warnings.filter(w => !w.expiresAt || w.expiresAt > now);
    
    const index = parseInt(warningIndex);
    if (isNaN(index) || index < 0 || index >= activeWarnings.length) {
      return res.status(400).json({ error: 'Invalid warning index' });
    }
    
    // Find the warning in the full array using issuedAt as unique identifier
    const targetWarning = activeWarnings[index];
    const warningInArray = user.warnings.find(w => 
      w.issuedAt && targetWarning.issuedAt &&
      w.issuedAt.getTime() === targetWarning.issuedAt.getTime() &&
      w.type === targetWarning.type &&
      w.message === targetWarning.message
    );
    
    if (!warningInArray) {
      return res.status(404).json({ error: 'Warning not found' });
    }
    
    // Check if warning is expired
    if (warningInArray.expiresAt && warningInArray.expiresAt < now) {
      return res.status(400).json({ error: 'Warning has expired' });
    }
    
    // Mark as acknowledged
    if (!warningInArray.acknowledgedAt) {
      warningInArray.acknowledgedAt = new Date();
      await user.save();
    }
    
    res.json({ message: 'Warning acknowledged', warning: warningInArray });
  } catch (error) {
    console.error('Error acknowledging warning:', error);
    res.status(500).json({ error: 'Failed to acknowledge warning', details: error.message });
  }
});

// Admin: Issue warning to user
router.post('/admin/warnings', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { userId, type, message, reason, expiresInDays } = req.body;
    
    if (!userId || !type || !message) {
      return res.status(400).json({ error: 'Missing required fields: userId, type, message' });
    }
    
    const validTypes = ['info', 'warning', 'final_warning', 'suspension_notice'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ error: 'Invalid warning type' });
    }
    
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Calculate expiration date
    let expiresAt = null;
    if (expiresInDays && expiresInDays > 0) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + parseInt(expiresInDays));
    }
    
    // Create warning
    const warning = {
      type,
      message: message.trim(),
      reason: reason?.trim() || null,
      issuedBy: req.user._id,
      issuedAt: new Date(),
      acknowledgedAt: null,
      expiresAt
    };
    
    targetUser.warnings.push(warning);
    
    // ✅ Recalculate warning counts based on non-expired warnings only
    const now = new Date();
    const activeWarnings = targetUser.warnings.filter(w => !w.expiresAt || w.expiresAt > now);
    
    // Count only non-expired warnings
    targetUser.warningCount = activeWarnings.filter(w => 
      w.type === 'warning' || w.type === 'final_warning' || w.type === 'suspension_notice'
    ).length;
    
    targetUser.finalWarningCount = activeWarnings.filter(w => w.type === 'final_warning').length;
    
    await targetUser.save();
    
    // ✅ Automatic escalation logic (using recalculated counts)
    const WARNING_THRESHOLD = 3; // After 3 warnings, temp ban
    const FINAL_WARNING_THRESHOLD = 2; // After 2 final warnings, temp ban
    const TEMP_BAN_DAYS = 7; // 7 day temp ban
    
    // Use the recalculated counts (only non-expired warnings)
    if (targetUser.warningCount >= WARNING_THRESHOLD || targetUser.finalWarningCount >= FINAL_WARNING_THRESHOLD) {
      // Apply temporary ban
      const banUntil = new Date();
      banUntil.setDate(banUntil.getDate() + TEMP_BAN_DAYS);
      targetUser.accountLockedUntil = banUntil;
      targetUser.isActive = false;
      
      // Add suspension notice
      targetUser.warnings.push({
        type: 'suspension_notice',
        message: `Your account has been temporarily suspended for ${TEMP_BAN_DAYS} days due to multiple warnings.`,
        reason: 'Automatic suspension after multiple warnings',
        issuedBy: req.user._id,
        issuedAt: new Date(),
        acknowledgedAt: null,
        expiresAt: banUntil
      });
      
      await targetUser.save();
      
      // Send email notification
      try {
        const emailService = require('../utils/emailService');
        await emailService.sendWarningEmail(targetUser.email, {
          type: 'suspension_notice',
          message: `Your account has been temporarily suspended for ${TEMP_BAN_DAYS} days due to multiple warnings.`,
          reason: 'Automatic suspension after multiple warnings'
        });
      } catch (emailError) {
        console.error('Error sending warning email:', emailError);
        // Don't fail the request if email fails
      }
      
      // Create platform notification
      try {
        const notificationService = require('../services/notificationService');
        await notificationService.createNotification({
          userId: targetUser._id,
          type: 'warning',
          title: 'Account Suspended',
          message: `Your account has been temporarily suspended for ${TEMP_BAN_DAYS} days due to multiple warnings.`,
          link: '/profile',
          linkText: 'View Profile',
          relatedUserId: req.user._id
        });
      } catch (notifError) {
        console.error('Error creating warning notification:', notifError);
        // Don't fail the request if notification fails
      }
    } else {
      // Send email notification for regular warnings
      try {
        const emailService = require('../utils/emailService');
        await emailService.sendWarningEmail(targetUser.email, {
          type,
          message: message.trim(),
          reason: reason?.trim() || null
        });
      } catch (emailError) {
        console.error('Error sending warning email:', emailError);
        // Don't fail the request if email fails
      }
      
      // Create platform notification
      try {
        const notificationService = require('../services/notificationService');
        
        // Generate appropriate title based on warning type
        let title = 'Warning Issued';
        if (type === 'info') {
          title = 'Information Notice';
        } else if (type === 'warning') {
          title = 'Warning Issued';
        } else if (type === 'final_warning') {
          title = 'Final Warning';
        } else if (type === 'suspension_notice') {
          title = 'Account Suspension Notice';
        }
        
        await notificationService.createNotification({
          userId: targetUser._id,
          type: 'warning',
          title,
          message: message.trim(),
          link: '/profile',
          linkText: 'View Profile',
          relatedUserId: req.user._id
        });
      } catch (notifError) {
        console.error('Error creating warning notification:', notifError);
        // Don't fail the request if notification fails
      }
    }
    
    // Populate issuedBy for response
    await User.populate(warning, { path: 'issuedBy', select: 'username _id' });
    
    res.json({
      message: 'Warning issued successfully',
      warning,
      warningCount: targetUser.warningCount,
      finalWarningCount: targetUser.finalWarningCount,
      accountLocked: !!targetUser.accountLockedUntil
    });
  } catch (error) {
    console.error('Error issuing warning:', error);
    res.status(500).json({ error: 'Failed to issue warning', details: error.message });
  }
});

function sendPurgeError(res, error, fallback) {
  const status = Number(error.status) || 500;
  if (status >= 500) {
    console.error(fallback, error);
    return res.status(500).json({ error: fallback });
  }
  return res.status(status).json({ error: error.message || fallback });
}

// Admin: Create a flagged test user (password account, joined to Global Party)
router.post('/admin/test-users', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { username, password, balance } = req.body || {};
    const result = await userPurgeService.createTestUser({
      username,
      password,
      balancePounds: balance,
    });
    return res.status(201).json(result);
  } catch (error) {
    return sendPurgeError(res, error, 'Failed to create test user');
  }
});

// Admin: Preview what a permanent delete would unwind
router.get('/admin/users/:userId/purge-preview', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const preview = await userPurgeService.previewPurge(req.params.userId);
    return res.json(preview);
  } catch (error) {
    return sendPurgeError(res, error, 'Failed to preview user deletion');
  }
});

// Admin: Flag an existing non-admin account as a test user so it can be purged
router.post('/admin/users/:userId/mark-test', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const result = await userPurgeService.markTestUser(req.params.userId, {
      actor: req.user,
      confirmUsername: req.body?.confirmUsername,
    });
    return res.json(result);
  } catch (error) {
    return sendPurgeError(res, error, 'Failed to flag test user');
  }
});

// Admin: Permanently delete a test user and unwind their tips
router.delete('/admin/users/:userId', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const result = await userPurgeService.purgeUser(req.params.userId, {
      actor: req.user,
      confirmUsername: req.body?.confirmUsername,
    });
    return res.json(result);
  } catch (error) {
    return sendPurgeError(res, error, 'Failed to delete user');
  }
});

// Admin: Get all warnings for a user
router.get('/admin/users/:userId/warnings', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    
    const user = await User.findById(userId).select('warnings warningCount finalWarningCount username email');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // ✅ Recalculate warning counts to ensure accuracy
    const now = new Date();
    const activeWarnings = user.warnings.filter(w => !w.expiresAt || w.expiresAt > now);
    const activeWarningCount = activeWarnings.filter(w => 
      w.type === 'warning' || w.type === 'final_warning' || w.type === 'suspension_notice'
    ).length;
    const activeFinalWarningCount = activeWarnings.filter(w => w.type === 'final_warning').length;
    
    // Populate issuedBy for all warnings
    await User.populate(user.warnings, { path: 'issuedBy', select: 'username _id' });
    
    res.json({
      warnings: user.warnings, // Return all warnings (including expired) for history
      activeWarnings: activeWarnings, // Also return active warnings separately
      warningCount: activeWarningCount, // Use recalculated count
      finalWarningCount: activeFinalWarningCount, // Use recalculated count
      username: user.username,
      email: user.email
    });
  } catch (error) {
    console.error('Error fetching user warnings:', error);
    res.status(500).json({ error: 'Failed to fetch user warnings', details: error.message });
  }
});

// Admin: Manually unlock a user account
router.post('/admin/users/:userId/unlock', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    if (!user.accountLockedUntil) {
      return res.status(400).json({ error: 'User account is not locked' });
    }
    
    // Unlock account
    user.accountLockedUntil = null;
    user.isActive = true;
    await user.save();
    
    // Create notification
    try {
      const notificationService = require('../services/notificationService');
      await notificationService.createNotification({
        userId: user._id,
        type: 'info',
        title: 'Account Unlocked',
        message: 'Your account has been manually unlocked by an administrator.',
        link: '/profile',
        linkText: 'View Profile',
        relatedUserId: req.user._id
      });
    } catch (notifError) {
      console.error('Error creating unlock notification:', notifError);
    }
    
    res.json({
      message: 'Account unlocked successfully',
      userId: userId,
      username: user.username
    });
  } catch (error) {
    console.error('Error unlocking account:', error);
    res.status(500).json({ error: 'Failed to unlock account', details: error.message });
  }
});

// Admin: Revoke/Delete a warning
router.delete('/admin/users/:userId/warnings/:warningIndex', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { userId, warningIndex } = req.params;
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const index = parseInt(warningIndex);
    if (isNaN(index) || index < 0 || index >= user.warnings.length) {
      return res.status(400).json({ error: 'Invalid warning index' });
    }
    
    const warning = user.warnings[index];
    
    // Remove warning from array
    user.warnings.splice(index, 1);
    
    // ✅ Recalculate warning counts
    const now = new Date();
    const activeWarnings = user.warnings.filter(w => !w.expiresAt || w.expiresAt > now);
    user.warningCount = activeWarnings.filter(w => 
      w.type === 'warning' || w.type === 'final_warning' || w.type === 'suspension_notice'
    ).length;
    user.finalWarningCount = activeWarnings.filter(w => w.type === 'final_warning').length;
    
    // ✅ If account was locked due to warnings and count is now below threshold, unlock
    if (user.accountLockedUntil && user.warningCount < 3 && user.finalWarningCount < 2) {
      user.accountLockedUntil = null;
      user.isActive = true;
      
      // Create notification about unlock
      try {
        const notificationService = require('../services/notificationService');
        await notificationService.createNotification({
          userId: user._id,
          type: 'info',
          title: 'Account Unlocked',
          message: 'Your account has been unlocked as a warning was revoked.',
          link: '/profile',
          linkText: 'View Profile',
          relatedUserId: req.user._id
        });
      } catch (notifError) {
        console.error('Error creating unlock notification:', notifError);
      }
    }
    
    await user.save();
    
    res.json({
      message: 'Warning revoked successfully',
      warning: warning,
      warningCount: user.warningCount,
      finalWarningCount: user.finalWarningCount,
      accountUnlocked: !user.accountLockedUntil
    });
  } catch (error) {
    console.error('Error revoking warning:', error);
    res.status(500).json({ error: 'Failed to revoke warning', details: error.message });
  }
});

// ========================================
// ADMIN: REFUND REQUEST MANAGEMENT
// ========================================

/**
 * @route   GET /api/users/admin/refunds
 * @desc    Get all refund requests (admin only)
 * @access  Private (admin only)
 */
router.get('/admin/refunds', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, page = 1, limit = 50 } = req.query;
    const RefundRequest = require('../models/RefundRequest');
    const User = require('../models/User');
    
    const query = {};
    if (status) {
      query.status = status;
    }
    
    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    const refundRequests = await RefundRequest.find(query)
      .populate('userId', 'username email profilePic uuid')
      .populate('bidId', 'amount createdAt status')
      .populate('partyId', 'name type')
      .populate('mediaId', 'title artist coverArt')
      .sort({ requestedAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));
    
    const total = await RefundRequest.countDocuments(query);
    
    const formattedRequests = refundRequests.map(request => ({
      _id: request._id,
      uuid: request.uuid,
      bidId: request.bidId?._id || request.bidId,
      userId: request.userId?._id || request.userId,
      user: request.userId && typeof request.userId === 'object' ? {
        _id: request.userId._id,
        username: request.userId.username || request.username,
        email: request.userId.email,
        profilePic: request.userId.profilePic,
        uuid: request.userId.uuid
      } : null,
      partyId: request.partyId?._id || request.partyId,
      party: request.partyId && typeof request.partyId === 'object' ? {
        _id: request.partyId._id,
        name: request.partyId.name || request.partyName,
        type: request.partyId.type
      } : null,
      mediaId: request.mediaId?._id || request.mediaId,
      media: request.mediaId && typeof request.mediaId === 'object' ? {
        _id: request.mediaId._id,
        title: request.mediaId.title || request.mediaTitle,
        artist: request.mediaId.artist || request.mediaArtist,
        coverArt: request.mediaId.coverArt
      } : (request.mediaTitle ? {
        title: request.mediaTitle,
        artist: request.mediaArtist,
        coverArt: null
      } : null),
      amount: request.amount,
      amountPounds: request.amount / 100,
      reason: request.reason,
      status: request.status,
      requestedAt: request.requestedAt,
      processedBy: request.processedBy,
      processedAt: request.processedAt,
      rejectionReason: request.rejectionReason,
      username: request.username,
      mediaTitle: request.mediaTitle,
      mediaArtist: request.mediaArtist,
      partyName: request.partyName,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt
    }));
    
    res.json({
      success: true,
      refunds: formattedRequests,
      total: total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('Error fetching refund requests:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch refund requests',
      details: error.message
    });
  }
});

/**
 * @route   POST /api/users/admin/refunds/:requestId/process
 * @desc    Process a refund request (approve or reject)
 * @access  Private (admin only)
 */
router.post('/admin/refunds/:requestId/process', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { requestId } = req.params;
    const { status, rejectionReason } = req.body;
    const adminId = req.user._id;
    
    if (!status || !['approved', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        error: 'Status is required and must be "approved" or "rejected"'
      });
    }
    
    const RefundRequest = require('../models/RefundRequest');
    const Bid = require('../models/Bid');
    const User = require('../models/User');
    const Media = require('../models/Media');
    const Party = require('../models/Party');
    const bidMetricsEngine = require('../services/bidMetricsEngine');
    const artistEscrowService = require('../services/artistEscrowService');
    const notificationService = require('../services/notificationService');
    
    // Find the refund request
    const refundRequest = await RefundRequest.findById(requestId)
      .populate('userId', 'username email balance')
      .populate('bidId')
      .populate('partyId')
      .populate('mediaId');
    
    if (!refundRequest) {
      return res.status(404).json({
        success: false,
        error: 'Refund request not found'
      });
    }
    
    if (refundRequest.status !== 'pending') {
      return res.status(400).json({
        success: false,
        error: `Refund request is already ${refundRequest.status}`
      });
    }
    
    const bid = refundRequest.bidId;
    const user = refundRequest.userId;
    const media = refundRequest.mediaId;
    const party = refundRequest.partyId;
    
    if (status === 'approved') {
      // Check if bid is still active
      if (bid.status !== 'active') {
        return res.status(400).json({
          success: false,
          error: `Bid is already ${bid.status}`
        });
      }
      
      // Capture PRE balances BEFORE updating
      const userBalancePre = user.balance || 0;
      const mediaAggregatePre = media.globalMediaAggregate || 0;
      
      // Calculate user aggregate PRE (sum of all active bids BEFORE refund)
      const Bid = require('../models/Bid');
      const userBidsPre = await Bid.find({
        userId: user._id,
        status: 'active'
      }).lean();
      const userAggregatePre = userBidsPre.reduce((sum, bid) => sum + (bid.amount || 0), 0);
      
      // Create ledger entry FIRST (before balance update) to capture accurate PRE balances
      try {
        const tuneableLedgerService = require('../services/tuneableLedgerService');
        await tuneableLedgerService.createRefundEntry({
          userId: user._id,
          mediaId: media._id,
          partyId: party?._id || null,
          bidId: bid._id,
          amount: refundRequest.amount,
          userBalancePre,
          userAggregatePre,
          mediaAggregatePre,
          referenceTransactionId: refundRequest._id,
          metadata: {
            reason: refundRequest.reason,
            processedBy: adminId.toString()
          }
        });
      } catch (ledgerError) {
        console.error('Failed to create ledger entry for refund:', ledgerError);
        // Don't fail the refund if ledger entry fails - log and continue
      }
      
      // Refund the bid amount to user balance (restore welcome credit portion if any)
      const refundAmount = refundRequest.amount; // Already in pence
      const { restoreWelcomeCredit } = require('../utils/welcomeCreditHelper');
      restoreWelcomeCredit(user, bid.welcomeCreditAppliedPence || 0);
      user.balance = (user.balance || 0) + refundAmount;
      await user.save();
      
      // Update bid status
      bid.status = 'refunded';
      bid.refundedAt = new Date();
      bid.refundedBy = adminId; // Admin processed the refund
      bid.refundReason = `Admin approved refund request: ${refundRequest.reason}`;
      await bid.save();
      
      // Reverse escrow allocation if possible
      try {
        const artistEscrowService = require('../services/artistEscrowService');
        await artistEscrowService.reverseEscrowForBid(bid, refundAmount);
      } catch (escrowError) {
        console.error('Error reversing escrow allocation:', escrowError);
        // Don't fail the refund if escrow reversal fails - flag for admin review
      }
      
      // Update metrics
      try {
        await bidMetricsEngine.updateMetricsForBidChange({
          _id: bid._id,
          userId: bid.userId,
          mediaId: bid.mediaId,
          partyId: bid.partyId,
          amount: bid.amount
        }, 'delete');
      } catch (metricsError) {
        console.error('Error updating metrics after refund:', metricsError);
      }
      
      // Remove bid from party media entry
      if (party) {
        const mediaIndex = party.media.findIndex(entry => {
          const entryMediaId = entry.mediaId?._id ? entry.mediaId._id.toString() : entry.mediaId?.toString();
          return entryMediaId === bid.mediaId.toString();
        });
        
        if (mediaIndex !== -1) {
          const mediaEntry = party.media[mediaIndex];
          mediaEntry.partyBids = mediaEntry.partyBids.filter(
            bidRef => bidRef.toString() !== bid._id.toString()
          );
          await party.save();
        }
      }
      
      // Update refund request
      refundRequest.status = 'approved';
      refundRequest.processedBy = adminId;
      refundRequest.processedAt = new Date();
      await refundRequest.save();

      try {
        const tuneBytesService = require('../services/tuneBytesService');
        tuneBytesService.scheduleRecalculateForMedia(bid.mediaId);
      } catch (tuneBytesError) {
        console.error('Failed to schedule TuneBytes recalc after refund:', tuneBytesError);
      }
      
      // Notify user
      try {
        await notificationService.createNotification({
          userId: user._id,
          type: 'refund_approved',
          title: 'Refund Approved',
          message: `Your refund request of £${(refundAmount / 100).toFixed(2)} for "${bid.mediaTitle}" has been approved.`,
          link: '/wallet',
          linkText: 'View Wallet',
          relatedBidId: bid._id,
          relatedMediaId: bid.mediaId
        });
      } catch (notifError) {
        console.error('Failed to send refund approval notification:', notifError);
      }
      
      console.log(`✅ Admin ${req.user.username} approved refund request ${requestId}: £${(refundAmount / 100).toFixed(2)}`);
      
      res.json({
        success: true,
        message: 'Refund approved and processed',
        refundRequest: {
          _id: refundRequest._id,
          status: refundRequest.status,
          processedAt: refundRequest.processedAt
        },
        refundAmount: refundAmount,
        refundAmountPounds: refundAmount / 100
      });
      
    } else {
      // Rejected
      if (rejectionReason && !rejectionReason.trim()) {
        return res.status(400).json({
          success: false,
          error: 'Rejection reason is required when rejecting a refund request'
        });
      }
      
      // Update refund request
      refundRequest.status = 'rejected';
      refundRequest.processedBy = adminId;
      refundRequest.processedAt = new Date();
      refundRequest.rejectionReason = rejectionReason?.trim() || 'Refund request rejected';
      await refundRequest.save();
      
      // Notify user
      try {
        await notificationService.createNotification({
          userId: user._id,
          type: 'refund_rejected',
          title: 'Refund Request Rejected',
          message: `Your refund request of £${(refundRequest.amount / 100).toFixed(2)} for "${bid.mediaTitle}" has been rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ''}`,
          link: '/wallet',
          linkText: 'View Wallet',
          relatedBidId: bid._id,
          relatedMediaId: bid.mediaId
        });
      } catch (notifError) {
        console.error('Failed to send refund rejection notification:', notifError);
      }
      
      console.log(`❌ Admin ${req.user.username} rejected refund request ${requestId}`);
      
      res.json({
        success: true,
        message: 'Refund request rejected',
        refundRequest: {
          _id: refundRequest._id,
          status: refundRequest.status,
          processedAt: refundRequest.processedAt,
          rejectionReason: refundRequest.rejectionReason
        }
      });
    }
    
  } catch (error) {
    console.error('Error processing refund request:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to process refund request',
      details: error.message
    });
  }
});

module.exports = router;
