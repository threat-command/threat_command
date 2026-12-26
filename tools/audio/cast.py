"""Voice casting for the 2050 skin: a cast key (used in docs/skins/2050/voice/<faction>.json) to an ElevenLabs voice on the account
(GET /v2/voices). Some voices play a part in two factions; the faction treatments in post.py keep them apart."""

VOICES = {
    # Argent: calm professional radio.
    'argent_soldier': 'pNInz6obpgDQGcFmaJgB',   # Adam, firm
    'argent_eva': 'Xb7hH8MSUJpSbSDYk0k2',       # Alice, clear
    'argent_female': 'EXAVITQu4vr4xnSDxMaL',    # Sarah, confident
    'argent_wraith': 'CwhRBWXzGAHq8TQ4Fs17',    # Roger, laid-back resonant
    'argent_whisper': 'SAz9YHcvj6GT2YYXdXww',   # River, neutral calm
    'argent_tech': 'TX3LPaxmHKxFdv7VOQHJ',      # Liam, energetic
    'argent_operator': 'cjVigY5qzO86Huf0OWal',  # Eric, smooth
    'argent_crew': 'nPczCjzI2devNBz1zQrb',      # Brian, deep
    'argent_crew2': 'bIHbv24MWmeRgasZH58o',     # Will, relaxed
    'argent_medic': 'XrExE9yKIg1WjnnlVkGX',     # Matilda, professional
    'argent_pilot': 'hpp4J3VqNfWAUOO0d1Us',     # Bella, professional
    'argent_pilot2': 'WAhoMTNdLdMoq1j3wf3I',    # Hope, smooth
    # Kiln: disciplined, collective.
    'kiln_a': 'SOYHLrjzK2X1ezoPC6cr',           # Harry, fierce
    'kiln_b': 'N2lVS1w4EtoT3dr4eOWO',           # Callum, husky
    'kiln_c': 'pqHfZKP75CvOlQylNhV4',           # Bill, mature
    'kiln_eva': 'onwK4e9ZLuTAKqWW03F9',         # Daniel, formal broadcaster
    'kiln_tech': 'pFZP5JQG7iQjIQuC4Bku',        # Lily, confident
    'kiln_vesper': 'Qbw4VpyUrHEG7NigKzty',      # Kristen, cold
    'kiln_commander': 'JBFqnCBsd6RMkjVDRZzb',   # George, mature
    'kiln_driver': 'nPczCjzI2devNBz1zQrb',      # Brian
    'kiln_crew': 'bIHbv24MWmeRgasZH58o',        # Will
    'kiln_pilot': 'cjVigY5qzO86Huf0OWal',       # Eric
    'kiln_general': 'pNInz6obpgDQGcFmaJgB',     # Adam
    # Fray: informal street radio.
    'fray_soldier': 'iP95p4xoKVk53GoZ742B',     # Chris, casual
    'fray_eva': 'IKne3meq5aSn9XLyUdCD',         # Charlie, energetic
    'fray_female': 'FGY2WhTYpPnrIDTdsKH5',      # Laura, quirky
    'fray_young': 'TX3LPaxmHKxFdv7VOQHJ',       # Liam
    'fray_tinker': 'pqHfZKP75CvOlQylNhV4',      # Bill
    'fray_jack': 'N2lVS1w4EtoT3dr4eOWO',        # Callum, trickster
    'fray_nomad': 'nPczCjzI2devNBz1zQrb',       # Brian, deep
    'fray_glitch': 'cgSgspJ2msm6clMCkdW9',      # Jessica, playful
    'fray_crew': 'bIHbv24MWmeRgasZH58o',        # Will
    'fray_bandit': 'IKne3meq5aSn9XLyUdCD',      # Charlie
    'fray_trojan': 'SAz9YHcvj6GT2YYXdXww',      # River, too calm
    'fray_ark': 'SOYHLrjzK2X1ezoPC6cr',         # Harry
}
