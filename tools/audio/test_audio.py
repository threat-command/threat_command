"""Offline tests for the sound tools (no network): synth recipes are deterministic per seed and differ between seeds, every recipe makes sound
of a sane length, WAVs come out 16-bit mono 48 kHz at the requested peak, and the sox/ffmpeg steps trim, layer and normalise as documented.
Run: python3 -m unittest tools/audio/test_audio.py"""
import copy, glob, json, os, subprocess, sys, tempfile, unittest, wave

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import lines  # noqa: E402
import post  # noqa: E402
import script  # noqa: E402
import synth  # noqa: E402
import voices  # noqa: E402
import fish  # noqa: E402
import page  # noqa: E402
import sfx  # noqa: E402
import local  # noqa: E402
import verify  # noqa: E402
import expressive  # noqa: E402
import mlx_worker  # noqa: E402
import pack  # noqa: E402
import unmanned  # noqa: E402
import machine  # noqa: E402
import null_pilot  # noqa: E402
import library  # noqa: E402
import movement_pack  # noqa: E402
from unittest import mock  # noqa: E402


def read(path):
    with wave.open(path) as w:
        return w.getnchannels(), w.getsampwidth(), w.getframerate(), np.frombuffer(w.readframes(w.getnframes()), '<i2') / 32768


def tone(path, seconds, lead=0.0, tail=0.0, freq=440.0, amp=0.5):
    """A sine with optional silence before and after, written straight to WAV (no normalising)."""
    t = np.arange(int(seconds * synth.RATE)) / synth.RATE
    x = np.concatenate([np.zeros(int(lead * synth.RATE)), amp * np.sin(2 * np.pi * freq * t), np.zeros(int(tail * synth.RATE))])
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(synth.RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())


class Recipes(unittest.TestCase):
    def test_every_recipe_is_deterministic_and_seed_dependent(self):
        self.assertEqual(len(synth.RECIPES), 9)
        for name in synth.RECIPES:
            with self.subTest(name):
                a, b, c = synth.render(name, 5), synth.render(name, 5), synth.render(name, 6)
                np.testing.assert_array_equal(a, b)
                self.assertFalse(len(a) == len(c) and np.allclose(a, c), 'two seeds gave the same take')

    def test_every_recipe_makes_sound_of_a_sane_length(self):
        for name in synth.RECIPES:
            with self.subTest(name):
                x = synth.render(name, 1)
                self.assertGreater(len(x) / synth.RATE, 0.1)
                self.assertLess(len(x) / synth.RATE, 2.0)
                self.assertGreater(np.sqrt(np.mean(x ** 2)), 0.01)
                self.assertTrue(np.all(np.isfinite(x)))

    def test_unit_voice_recipes_shape_every_cue_kind_and_scale_with_pitch(self):
        for name in ['drone_chirp', 'horn_blip', 'robot_chitter']:
            for kind in synth.VOICE_KINDS:
                with self.subTest(f'{name} {kind}'):
                    a = synth.render(name, 9, kind=kind, pitch=1.0)
                    np.testing.assert_array_equal(a, synth.render(name, 9, kind=kind, pitch=1.0))
                    self.assertGreater(len(a) / synth.RATE, 0.1)
                    self.assertLess(len(a) / synth.RATE, 2.0)
                    self.assertGreater(np.sqrt(np.mean(a ** 2)), 0.01)

        def centroid(x):
            mag = np.abs(np.fft.rfft(x))
            return float(np.sum(np.fft.rfftfreq(len(x), 1 / synth.RATE) * mag) / np.sum(mag))
        self.assertGreater(centroid(synth.render('drone_chirp', 9, kind='move', pitch=1.4)), 1.5 * centroid(synth.render('drone_chirp', 9, kind='move', pitch=0.6)))

    def test_twin_laser_has_two_shots(self):
        # The second zap starts 50-80 ms after the first: the envelope must rise again inside that window.
        x = np.abs(synth.render('twin_laser', 3))
        hop = synth.RATE // 200  # 5 ms frames
        env = np.array([x[i:i + hop].max() for i in range(0, len(x) - hop, hop)])
        rises = np.flatnonzero((env[1:] > 0.5 * env.max()) & (env[:-1] < 0.5 * env.max()))
        self.assertGreaterEqual(len(rises), 2)


class Wav(unittest.TestCase):
    def test_write_wav_format_and_peak(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'a.wav')
            synth.write_wav(p, synth.render('laser_zap', 1) * 0.1, peak_db=-6.0)
            ch, width, rate, x = read(p)
            self.assertEqual((ch, width, rate), (1, 2, 48_000))
            self.assertAlmostEqual(20 * np.log10(np.abs(x).max()), -6.0, delta=0.1)
            self.assertLess(np.abs(x[-10:]).max(), 0.01, 'the 5 ms fade-out is missing')


class Post(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def p(self, name):
        return os.path.join(self.d, name)

    def test_trim_cuts_both_ends(self):
        tone(self.p('in.wav'), 0.5, lead=0.4, tail=1.0)
        post.trim(self.p('in.wav'), self.p('out.wav'))
        n = len(read(self.p('out.wav'))[3]) / synth.RATE
        self.assertAlmostEqual(n, 0.56, delta=0.03)  # 0.5 s of tone + the 60 ms pad

    def test_trim_start_keeps_the_tail(self):
        tone(self.p('in.wav'), 0.5, lead=0.3, tail=0.4)
        post.trim_start(self.p('in.wav'), self.p('out.wav'))
        n = len(read(self.p('out.wav'))[3]) / synth.RATE
        self.assertAlmostEqual(n, 0.9, delta=0.02)

    def test_mix_applies_delay(self):
        tone(self.p('a.wav'), 0.2)
        tone(self.p('b.wav'), 0.2, freq=880)
        post.mix([self.p('a.wav'), self.p('b.wav')], self.p('m.wav'), delays_ms=[0, 300])
        n = len(read(self.p('m.wav'))[3]) / synth.RATE
        self.assertAlmostEqual(n, 0.5, delta=0.02)

    def test_peak_normalises(self):
        tone(self.p('a.wav'), 0.3, amp=0.99)
        post.peak(self.p('a.wav'), self.p('b.wav'), db=-3.0)
        x = read(self.p('b.wav'))[3]
        self.assertAlmostEqual(20 * np.log10(np.abs(x).max()), -3.0, delta=0.1)

    def test_every_faction_treatment_runs_and_band_limits(self):
        self.assertEqual(len(post.FILTERS), 6)
        tone(self.p('low.wav'), 0.5, freq=60, amp=0.5)
        for name in post.FILTERS:
            with self.subTest(name):
                post.treat(self.p('low.wav'), self.p(f'{name}.wav'), name)
                x = read(self.p(f'{name}.wav'))[3]
                self.assertGreater(len(x), 0)
        # A 60 Hz hum must be cut hard by the radio band-pass (it highpasses at 320 Hz).
        radio = read(self.p('argent_radio.wav'))[3]
        self.assertLess(np.sqrt(np.mean(radio ** 2)), 0.05)


class Lines(unittest.TestCase):
    REF = ['Our base is under attack.', 'Rangers, lead the way!', 'Waiting for orders.']

    def setUp(self):
        self.c = lines.Checker(self.REF)

    def test_a_copy_is_caught_whatever_its_punctuation_and_tags(self):
        why, zh = self.c.clash('[urgent] our BASE is under attack!!')
        self.assertEqual(zh, 'Our base is under attack.')

    def test_a_four_word_run_is_caught(self):
        why, zh = self.c.clash('Hey, our base is under fire again')
        self.assertIn('our base is under', why)

    def test_a_close_paraphrase_is_caught(self):
        self.assertIsNotNone(self.c.clash('Waiting on orders'))  # 2 of 3 words, no four-word run

    def test_an_original_line_passes(self):
        self.assertIsNone(self.c.clash('Alert. Hostile fire on the home grid.'))
        self.assertIsNone(self.c.clash('[shouting] Shoulder to shoulder, march!'))

    def test_reference_skips_non_speech_rows(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'ref.tsv')
            with open(p, 'w') as f:
                f.write('A.big\ta.wav\tYes, sir.\nA.big\tb.wav\t[BLANK_AUDIO]\nA.big\tc.wav\t\n')
            self.assertEqual(lines.load_reference(p), ['Yes, sir.'])


class Scripts(unittest.TestCase):
    def unit(self, name='Tank', **over):
        u = {'name': name, 'cast': ['argent_soldier'], 'select': ['a1', 'a2', 'a3', 'a4'], 'move': ['b1', 'b2', 'b3', 'b4'],
             'attack': ['c1', 'c2', 'c3', 'c4'], 'create': ['d1']}
        u.update(over)
        return u

    def doc(self, units, **eva_over):
        eva = {'cast': ['argent_eva'], 'treatment': 'argent_eva'}
        for event, n in script.EVA_COUNTS.items():
            eva[event] = [f'{event} {i}' for i in range(n)]
        eva.update(eva_over)
        return {'faction': 'test', 'treatment': 'argent_radio', 'eva': eva, 'units': units}

    def run_check(self, doc, reference=()):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'test.json')
            with open(p, 'w') as f:
                json.dump(doc, f)
            return script.check([p], lines.Checker(list(reference)))

    def test_a_valid_script_has_no_problems_and_names_its_events(self):
        ls, problems = self.run_check(self.doc([self.unit('Assault Bison')]))
        self.assertEqual(problems, [])
        self.assertEqual(len(ls), 13 + 29)  # a unit's 13, the EVA's 29 (InsufficientFunds since 2026-10-23; the ten hacking lines, 2026-10-27; the three Blackout lines, 2026-11-03)
        events = {ln.event for ln in ls}
        self.assertIn('AssaultBisonVoiceSelect', events)
        self.assertIn('EvaTest_LowPower', events)

    def test_wrong_counts_are_problems(self):
        _, problems = self.run_check(self.doc([self.unit(select=['only one'])], Victory=[]))
        self.assertTrue(any('Tank select has 1 lines, wants 4' in p for p in problems), problems)
        self.assertTrue(any('EVA Victory has 0 lines, wants 1' in p for p in problems), problems)

    def test_an_infantryman_may_have_two_death_lines(self):
        ls, problems = self.run_check(self.doc([self.unit(die=['Down...', 'Out...'])]))
        self.assertEqual(problems, [])
        self.assertIn('TankVoiceDie', {ln.event for ln in ls})
        _, problems = self.run_check(self.doc([self.unit(die=['Down...'])]))
        self.assertTrue(any('die has 1 lines, wants 2' in p for p in problems), problems)

    def test_a_hero_needs_six_lines_and_die_lines(self):
        _, problems = self.run_check(self.doc([self.unit(hero=True)]))
        self.assertTrue(any('select has 4 lines, wants 6' in p for p in problems))
        self.assertTrue(any('die has 0 lines, wants 2' in p for p in problems))

    def test_unknown_cast_repeats_and_copies_are_problems(self):
        u = self.unit(cast=['nobody'], attack=['Our base is under attack!', 'c2', 'c3', 'a1'])
        _, problems = self.run_check(self.doc([u]), reference=['Our base is under attack.'])
        self.assertTrue(any("unknown voice 'nobody'" in p for p in problems))
        self.assertTrue(any('repeats TankVoiceSelect 1' in p for p in problems))
        self.assertTrue(any("too close to Zero Hour" in p for p in problems))

    def test_the_real_scripts_are_complete(self):
        paths = script.faction_scripts(os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice'))
        self.assertEqual(len(paths), 4)
        ls, problems = script.check(paths, lines.Checker([]))
        self.assertEqual(problems, [])
        self.assertEqual(len(ls), 1114)  # 64 for the Spindle, Phalanx, Auger, Mandate (52) and the Blackout (12), 2026-11-03; 1050 before, with 3 Null Directive brown-out tier lines (2026-11-02); 823, then 32 infantry death lines and 6 InsufficientFunds lines (2026-10-23), then 30 hacking lines (2026-10-27), then 39 for the three Aggressive vehicles and 117 for Null Directive (2026-10-31)

    def test_credits_count_every_voice(self):
        ln = script.Line('X', 1, 'abcd', ('kiln_a', 'kiln_b'), 'kiln_radio')
        self.assertEqual(voices.credits(ln), 8)


class Align(unittest.TestCase):
    def test_slower_voices_are_stretched_to_the_first(self):
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, 'a.wav'), os.path.join(d, 'b.wav')
            tone(a, 1.0, tail=0.5)
            tone(b, 1.3, lead=0.2, freq=330)
            post.align([a, b], [a + '.al.wav', b + '.al.wav'])
            self.assertAlmostEqual(post.duration(a + '.al.wav'), post.duration(b + '.al.wav'), delta=0.03)

    def test_stretch_is_capped(self):
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, 'a.wav'), os.path.join(d, 'b.wav')
            tone(a, 0.5)
            tone(b, 1.5)
            post.align([a, b], [a + '.al.wav', b + '.al.wav'])
            self.assertAlmostEqual(post.duration(b + '.al.wav'), 1.56 / 1.33, delta=0.05)  # 1.33x at most, not squeezed to 0.5 s


class Fish(unittest.TestCase):
    """Request shapes, with the network replaced: the TTS model header, the private model upload, and the design call."""

    def setUp(self):
        self.sent = []
        patcher = mock.patch.dict(os.environ, {'FISH_AUDIO_API_KEY': 'k'})
        patcher.start()
        self.addCleanup(patcher.stop)

    def fake(self, reply):
        def _req(req, timeout):
            self.sent.append(req)
            return reply
        return mock.patch.object(fish, '_request', side_effect=_req)

    def test_tts_sends_the_production_model_and_voice(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, 'src.wav')
            tone(src, 0.3)
            with open(src, 'rb') as f, self.fake(f.read()):
                fish.tts('abc123', '[shouting] Go!', os.path.join(d, 'out.wav'))
            req = self.sent[0]
            self.assertEqual(req.full_url, 'https://api.fish.audio/v1/tts')
            self.assertEqual(req.get_header('Model'), 's2.1-pro')
            body = json.loads(req.data)
            self.assertEqual((body['reference_id'], body['text']), ('abc123', '[shouting] Go!'))
            self.assertEqual(read(os.path.join(d, 'out.wav'))[2], 48_000)

    def test_create_model_uploads_a_private_voice(self):
        with self.fake(json.dumps({'_id': 'm1'}).encode()):
            self.assertEqual(fish.create_model('T', b'RIFFdata', 'hello'), 'm1')
        data = self.sent[0].data
        self.assertIn(b'name="visibility"\r\n\r\nprivate', data)
        self.assertIn(b'name="type"\r\n\r\ntts', data)
        self.assertIn(b'RIFFdata', data)

    def test_design_decodes_every_candidate(self):
        import base64
        reply = json.dumps({'candidates': [{'audio_base64': base64.b64encode(b'one').decode()}, {'audio_base64': base64.b64encode(b'two').decode()}]})
        with self.fake(reply.encode()):
            self.assertEqual(fish.design('a calm voice', 'hello', n=2, seed=3), [b'one', b'two'])
        self.assertEqual(self.sent[0].get_header('Model'), 'voice-design-1')
        self.assertEqual(json.loads(self.sent[0].data)['seed'], 3)


class Compare(unittest.TestCase):
    def test_only_lines_in_every_batch_are_compared(self):
        with tempfile.TemporaryDirectory() as d:
            for name, events in (('a', ['X', 'Y']), ('b', ['Y', 'Z'])):
                b = os.path.join(d, name)
                m = []
                for ev in events:
                    os.makedirs(os.path.join(b, ev))
                    tone(os.path.join(b, ev, f'{ev}_1.wav'), 0.2)
                    m.append({'event': ev, 'take': 1, 'route': 'Voice', 'text': ev, 'treatment': 'fray_radio'})
                with open(os.path.join(b, 'manifest.json'), 'w') as f:
                    json.dump(m, f)
            out = os.path.join(d, 'c.html')
            self.assertEqual(page.compare(out, [(os.path.join(d, 'a'), 'A'), (os.path.join(d, 'b'), 'B')]), 1)
            with open(out) as f:
                html_text = f.read()
            self.assertEqual(html_text.count('<audio'), 2)


class Local(unittest.TestCase):
    def test_plain_strips_delivery_cues(self):
        self.assertEqual(local.plain('[shouting]  Shoulder to shoulder, [stern] march!'), 'Shoulder to shoulder, march!')

    def test_only_open_licences_are_cast(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'v.json')
            with open(p, 'w') as f:
                json.dump({'a': {'slug': 'x', 'license': 'CC0-1.0'}, 'b': {'slug': 'y', 'license': 'CC-BY-NC-4.0'}}, f)
            with self.assertRaises(ValueError):
                local.cast(p)

    def test_the_real_cast_is_open_and_covers_the_pilot(self):
        voices = local.cast()
        import pilot
        needed = {v for _, _, _, cast_keys, _ in pilot.VOICE for v in cast_keys}
        self.assertTrue(needed <= set(voices), needed - set(voices))
        for v in voices.values():
            self.assertIn(v['license'], {'CC0-1.0', 'CC-BY-4.0'})
            if v['license'] == 'CC-BY-4.0':
                self.assertTrue(v['credit'], 'a CC-BY voice needs its credit line')


class Verify(unittest.TestCase):
    def test_score_ignores_case_punctuation_apostrophes_and_cues(self):
        self.assertEqual(verify.score('frames warm. Go ahead,', "Frame's warm. Go ahead."), 1.0)
        self.assertEqual(verify.score('Shoulder to shoulder march', '[shouting] Shoulder to shoulder, march!'), 1.0)
        self.assertLess(verify.score('A late. Hostile fire on the home grid.', 'Alert. Hostile fire on the home grid.'), 1.0)

    def test_speak_checked_retakes_until_the_words_match_and_keeps_the_best(self):
        heard = iter(['makes a noise', 'make some noise'])
        spoken = []

        def speak(voice, text, path):
            spoken.append(path)
            tone(path, 0.2, freq=300 + 100 * len(spoken))

        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, 'out.wav')
            s, h, used = verify.speak_checked(speak, 'v', 'Make some noise!', out, tries=4, hear=lambda p: next(heard))
            self.assertEqual((s, h, used), (1.0, 'make some noise', 2))
            self.assertEqual(len(spoken), 2)
            self.assertTrue(os.path.exists(out))
            self.assertEqual(os.listdir(d), ['out.wav'], 'retake files must not be left behind')

    def test_one_stray_word_in_a_line_forces_a_retake(self):
        # The real case: Qwen3-TTS began the Fray announcer line with "Ant." and scored 0.92 against the script.
        heard = iter(['Ant. Heads up, they found the hideout.', 'Heads up, they found the hideout.'])
        with tempfile.TemporaryDirectory() as d:
            s, h, used = verify.speak_checked(lambda v, t, p: tone(p, 0.2), 'v', '[urgent] Heads up, they found the hideout!',
                                              os.path.join(d, 'out.wav'), tries=4, hear=lambda p: next(heard))
            self.assertEqual((s, used), (1.0, 2))

    def test_speak_checked_keeps_the_best_when_nothing_matches(self):
        heard = iter(['nothing like it', 'make some', 'zzz'])
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, 'out.wav')
            s, h, used = verify.speak_checked(lambda v, t, p: tone(p, 0.2), 'v', 'Make some noise!', out, tries=3,
                                              hear=lambda p: next(heard))
            self.assertEqual((h, used), ('make some', 3))
            self.assertLess(s, verify.MATCH)


class MlxEngines(unittest.TestCase):
    def test_kokoro_cast_covers_the_pilot_with_real_presets(self):
        import pilot
        needed = {v for _, _, _, cast_keys, _ in pilot.VOICE for v in cast_keys}
        k = local.kokoro_cast()
        self.assertTrue(needed <= set(k), needed - set(k))
        for voice in k.values():
            self.assertRegex(voice, r'^[ab][fm]_[a-z]+$')  # lang a/b sets American or British pronunciation

    def test_qwen_needs_a_transcript_and_file_for_every_reference_voice(self):
        for key, v in local.cast().items():
            self.assertTrue(v.get('file'), key)
            self.assertGreater(len(v.get('ref_text', '').split()), 5, key)

    def test_jobs_go_to_the_worker_and_come_back_resampled(self):
        class FakeWorker:
            def __init__(self):
                self.sent = []
                outer = self

                class In:
                    def write(self, s):
                        job = json.loads(s)
                        outer.sent.append(job)
                        tone(job['out'], 0.3)

                class Out:
                    def readline(self):
                        return json.dumps({'ok': True}) + '\n'
                self.stdin, self.stdout = In(), Out()

            def poll(self):
                return None
        fake = FakeWorker()
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(local._workers, {'kokoro': fake}):
            out = os.path.join(d, 'line.wav')
            local.kokoro_tts('bm_george', '[shouting] March!', out)
            self.assertEqual(fake.sent[0]['voice'], 'bm_george')
            self.assertEqual(fake.sent[0]['lang_code'], 'b')
            self.assertEqual(fake.sent[0]['text'], 'March!')
            self.assertEqual(read(out)[2], 48_000)
            self.assertEqual(os.listdir(d), ['line.wav'])

    def test_a_worker_error_is_raised(self):
        class Bad:
            stdin = type('I', (), {'write': lambda self, s: None})()
            stdout = type('O', (), {'readline': lambda self: json.dumps({'ok': False, 'error': 'boom'}) + '\n'})()

            def poll(self):
                return None
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(local._workers, {'qwen': Bad()}):
            with self.assertRaisesRegex(RuntimeError, 'boom'):
                local.qwen_tts('kiln_a', 'March!', os.path.join(d, 'x.wav'))


class Expressive(unittest.TestCase):
    def sweep(self, path, f0, f1, amp_lo=0.5, amp_hi=0.5, seconds=1.0):
        t = np.arange(int(seconds * synth.RATE)) / synth.RATE
        f = f0 * (f1 / f0) ** (t / seconds)
        amp = amp_lo + (amp_hi - amp_lo) * t / seconds
        x = amp * np.sin(2 * np.pi * np.cumsum(f) / synth.RATE)
        with wave.open(path, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(synth.RATE)
            w.writeframes((x * 32767).astype('<i2').tobytes())

    def test_a_moving_voice_measures_wider_than_a_flat_one(self):
        with tempfile.TemporaryDirectory() as d:
            flat, lively = os.path.join(d, 'flat.wav'), os.path.join(d, 'lively.wav')
            self.sweep(flat, 150, 152)
            self.sweep(lively, 120, 190, amp_lo=0.08, amp_hi=0.8)  # about 8 semitones up and 20 dB louder
            mf, ml = expressive.measure(flat), expressive.measure(lively)
            self.assertLess(mf['pitch_range'], 1.0)
            self.assertGreater(ml['pitch_range'], 4.0)
            self.assertGreater(ml['loud_range'], mf['loud_range'] + 6)

    def test_an_octave_slip_is_folded_back(self):
        # Autocorrelation often reads a voice an octave off; a line that jumps 150 -> 300 Hz must not count as 12 semitones of acting.
        with tempfile.TemporaryDirectory() as d:
            a, b, p = os.path.join(d, 'a.wav'), os.path.join(d, 'b.wav'), os.path.join(d, 'ab.wav')
            tone(a, 0.5, freq=150)
            tone(b, 0.5, freq=300)
            post._run(['-i', a, '-i', b, '-filter_complex', '[0][1]concat=n=2:v=0:a=1', p])
            self.assertLess(expressive.measure(p)['pitch_range'], 2.0)

    def test_typical_pitch_finds_the_tone(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 't.wav')
            tone(p, 0.6, freq=200)
            self.assertAlmostEqual(expressive.typical_pitch(p), 200, delta=6)


class Worker(unittest.TestCase):
    def test_every_model_setting_reaches_generate(self):
        job = {'text': 'x', 'out': 'y.wav', 'instruct': 'stern', 'ref_audio': 'r.wav', 'ref_text': 't', 'exaggeration': 0.9, 'voice': 'v'}
        self.assertEqual(mlx_worker.generate_kwargs(job),
                         {'instruct': 'stern', 'ref_audio': 'r.wav', 'ref_text': 't', 'exaggeration': 0.9, 'voice': 'v'})


class Delivery(unittest.TestCase):
    def test_cues_become_acting_directions_and_untagged_lines_get_the_faction_energy(self):
        how, heightened = local.delivery('kiln_a', '[shouting] Second line, present!')
        self.assertTrue(heightened)
        self.assertIn('shouting', how)
        how, heightened = local.delivery('fray_soldier', 'Taking the back alleys.')
        self.assertFalse(heightened)
        self.assertEqual(how, local.FACTION_ENERGY['fray'])

    def test_design_instruction_carries_the_part_and_the_delivery(self):
        sent = []
        with tempfile.TemporaryDirectory() as d, mock.patch.object(local, '_job', lambda engine, job, out: sent.append((engine, job))):
            local.qwen_design_tts('fray_eva', '[urgent] Heads up!', os.path.join(d, 'x.wav'))
        engine, job = sent[0]
        self.assertEqual(engine, 'qwen-design')
        self.assertEqual(job['text'], 'Heads up!')
        self.assertIn('rebel radio channel', job['instruct'])
        self.assertIn('Delivery: urgent and alarmed', job['instruct'])  # the part description also says 'urgent'

    def test_design_then_clone_designs_each_part_once(self):
        sent = []

        def fake_job(engine, job, out):
            sent.append(engine)
            tone(out, 0.6, freq=140)  # an adult male pitch, inside the part's band
        with tempfile.TemporaryDirectory() as d, mock.patch.object(local, '_job', fake_job), \
                mock.patch.object(local, 'DESIGNED_DIR', os.path.join(d, 'designed')):
            for i in range(3):
                local.qwen_clone_tts('argent_soldier', f'Line {i}.', os.path.join(d, f'{i}.wav'))
        self.assertEqual(sent, ['qwen-design'] * 6 + ['qwen'] * 3)  # six candidates designed once, then one clone per line

    def test_a_childlike_design_is_rejected_and_the_adult_one_kept(self):
        with tempfile.TemporaryDirectory() as d:
            child, flat_adult, lively_adult = (os.path.join(d, n) for n in ('c.wav', 'f.wav', 'l.wav'))
            tone(child, 0.8, freq=410)  # the Fray announcer's first design sat at 414 Hz
            tone(flat_adult, 0.8, freq=190)
            Expressive.sweep(self, lively_adult, 170, 230, amp_lo=0.1, amp_hi=0.8)
            self.assertEqual(local.pick_candidate([child, flat_adult, lively_adult], 'fray_eva'), lively_adult)
            self.assertIsNone(local.pick_candidate([child], 'fray_eva'))

    def test_a_take_outside_the_pitch_band_is_retaken(self):
        heard = iter(['Heads up.', 'Heads up.'])
        pitches = iter([370, 210])  # the Fray announcer's clone came out at 369 Hz
        with tempfile.TemporaryDirectory() as d:
            s, h, used = verify.speak_checked(lambda v, t, p: tone(p, 0.6, freq=next(pitches)), 'fray_eva', 'Heads up!',
                                              os.path.join(d, 'out.wav'), tries=4, hear=lambda p: next(heard),
                                              accept=lambda p: local.in_band(p, 'fray_eva'))
            self.assertEqual((s, used), (1.0, 2))
            self.assertAlmostEqual(expressive.typical_pitch(os.path.join(d, 'out.wav')), 210, delta=8)

    def test_announcers_are_held_to_a_lower_band_than_shouting_soldiers(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'v.wav')
            tone(p, 0.6, freq=230)  # where the first Kiln announcer redesign landed
            self.assertTrue(local.in_band(p, 'kiln_a'))
            self.assertFalse(local.in_band(p, 'kiln_eva'))

    def test_announcers_use_the_rewritten_local_descriptions(self):
        i = local.design_instruction('fray_eva')
        self.assertIn('not a child', i)
        self.assertIn(local.ANNOUNCER_ENERGY, i)
        self.assertNotIn('calm', local.design_instruction('argent_eva'))
        self.assertIn(local.FACTION_ENERGY['kiln'], local.design_instruction('kiln_a'))


class Bulk(unittest.TestCase):
    """voices.py's qwen-clone path with the model and whisper replaced: retake on a bad hearing, pitch band, multi-voice mix."""

    def run_line(self, ln, heard, pitch=140):
        spoken = []

        def fake_clone(cast_key, text, out):
            spoken.append(cast_key)
            tone(out, 0.5, freq=pitch)
        with tempfile.TemporaryDirectory() as d, mock.patch.object(local, 'qwen_clone_tts', fake_clone), \
                mock.patch.object(verify, 'transcribe', lambda p: next(heard)), \
                mock.patch.object(local, 'DESIGNED_DIR', os.path.join(d, 'designed')):
            os.makedirs(os.path.join(d, 'designed'))
            for k in ln.cast:  # each part's designed voice at an ordinary adult pitch; lines are judged against it
                tone(os.path.join(d, 'designed', f'{k}.wav'), 0.6, freq=150 if k != 'fray_eva' else 210)
            checks = voices.speak(d, ln, 'qwen-clone', tries=3)
            final = voices.final_path(d, ln)
            return checks, spoken, os.path.exists(final), read(final)[2] if os.path.exists(final) else None

    def test_a_line_is_checked_retaken_and_treated(self):
        ln = script.Line('PartisanVoiceAttack', 1, '[excited] Make some noise!', ('fray_soldier',), 'fray_radio')
        checks, spoken, made, rate = self.run_line(ln, iter(['makes a noise', 'make some noise']))
        self.assertEqual(spoken, ['fray_soldier', 'fray_soldier'])
        self.assertEqual(checks, [{'voice': 'fray_soldier', 'match': 1.0, 'heard': 'make some noise', 'takes': 2}])
        self.assertTrue(made)
        self.assertEqual(rate, 48_000)

    def test_every_voice_of_a_crowd_line_is_checked(self):
        ln = script.Line('LevyVoiceMove', 1, '[shouting] March!', ('kiln_a', 'kiln_b'), 'kiln_radio')
        checks, spoken, made, _ = self.run_line(ln, iter(['march', 'march']))
        self.assertEqual([c['voice'] for c in checks], ['kiln_a', 'kiln_b'])
        self.assertTrue(made)

    def test_a_take_in_a_childs_range_is_flagged(self):
        ln = script.Line('EvaFray_LowPower', 1, 'Lights are flickering.', ('fray_eva',), 'fray_eva')
        checks, spoken, made, _ = self.run_line(ln, iter(['lights are flickering'] * 3), pitch=400)
        self.assertEqual(len(spoken), 3)  # retaken every time, then the best kept
        self.assertLess(checks[0]['match'], 0.95)


class LineChecks(unittest.TestCase):
    def test_a_shouted_line_may_rise_above_the_parts_voice_but_not_into_a_childs_range(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(local, 'DESIGNED_DIR', d):
            tone(os.path.join(d, 'kiln_pilot.wav'), 0.6, freq=160)
            shout, child, mumble = (os.path.join(d, n) for n in ('s.wav', 'c.wav', 'm.wav'))
            tone(shout, 0.6, freq=230)   # about 6 semitones up: a shout, kept (the fixed band rejected "Flint! Jet is hot!")
            tone(child, 0.6, freq=420)
            tone(mumble, 0.6, freq=100)  # 8 semitones down: not the same voice
            self.assertTrue(local.line_in_band(shout, 'kiln_pilot'))
            self.assertFalse(local.line_in_band(child, 'kiln_pilot'))
            self.assertFalse(local.line_in_band(mumble, 'kiln_pilot'))

    def test_spellings_and_names_whisper_cannot_know(self):
        self.assertEqual(verify.score('Breaking their armor!', 'Breaking their armour.'), 1.0)
        self.assertEqual(verify.score('The enemy is broken. The block endures.', '[stern] The enemy is broken. The Bloc endures.'), 1.0)
        self.assertIn('Warferry', verify.VOCABULARY)
        self.assertLess(verify.score('Stray for them.', 'Strafe them!'), 0.95)  # a real slip still fails


class VoicePages(unittest.TestCase):
    def test_one_page_per_faction_with_what_was_heard(self):
        with tempfile.TemporaryDirectory() as d:
            batch = os.path.join(d, 'b')
            ln = script.load(script.faction_scripts(os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice'))[0])[0][0]
            os.makedirs(os.path.join(batch, ln.event))
            tone(os.path.join(batch, ln.event, f'{ln.event}_{ln.take}.wav'), 0.3)
            with open(os.path.join(batch, 'manifest.json'), 'w') as f:
                json.dump([{'event': ln.event, 'take': ln.take, 'route': 'Voice', 'text': ln.text, 'treatment': ln.treatment,
                            'checks': [{'voice': 'x', 'match': 1.0, 'heard': 'HEARD-IT', 'takes': 1}]}], f)
            counts = page.voices(batch, os.path.join(d, 'pages'))
            self.assertEqual(sorted(counts), ['argent', 'fray', 'kiln', 'nulldirective'])
            self.assertEqual(sum(counts.values()), 1)
            with open(os.path.join(d, 'pages', 'argent.html')) as f:
                text = f.read()
            self.assertIn('HEARD-IT', text)
            self.assertIn('not recorded', text)



class Pack(unittest.TestCase):
    """tools/audio/pack.py: the 2050 audio pack's take discovery and the names its events carry."""

    def test_null_directive_is_voiced_under_the_games_side_name_through_the_vocoder(self):
        self.assertEqual(script.side_of('nulldirective'), 'NullDirective')
        self.assertEqual(script.side_of('kiln'), 'Kiln')
        ls, problems = script.load(os.path.join(pack.SCRIPTS, 'nulldirective.json'))
        self.assertEqual(problems, [])
        self.assertEqual(len(ls), 175)  # eleven units of 13, the announcer's 32 (29, and the 3 Blackout lines; of the 29, 26 and the 3 brown-out tier lines)
        self.assertIn('EvaNullDirective_HackIncoming', {l.event for l in ls})
        self.assertEqual({l.treatment for l in ls}, {'null_vocoder'})

    def test_the_pack_and_the_library_read_every_faction_of_the_script_list(self):
        self.assertEqual(pack.FACTIONS, list(script.FACTIONS))
        self.assertIn('nulldirective', pack.FACTIONS)
        lines_of = library.voice_lines()
        self.assertEqual(lines_of['EvaNullDirective_HackIncoming'], ['Foreign signal detected. Hack in progress.'])
        self.assertEqual(lines_of['StalkerVoiceSelect'][0], 'Stalker online.')
        self.assertEqual(library.faction_of_unit()[0]['Herald'], 'NullDirective')

    def test_a_null_vocoder_take_keeps_no_pitch_of_the_speaker(self):
        t = np.arange(int(synth.RATE * 0.8)) / synth.RATE
        low, high = [sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, 16)) * (0.5 + 0.5 * np.sin(2 * np.pi * 5 * t)) for f in (120.0, 190.0)]
        with tempfile.TemporaryDirectory() as d:
            pitches = []
            for name, x in (('low', low), ('high', high)):
                raw, wet = os.path.join(d, f'{name}.wav'), os.path.join(d, f'{name}.wet.wav')
                synth.write_wav(raw, x, peak_db=-6)
                null_pilot.vocoded(raw, wet)
                pitches.append(null_pilot.pitch_hz(wet))
        for p in pitches:
            self.assertAlmostEqual(p, 82, delta=4)

    def test_every_voiced_unit_is_a_2050_ruleset_object(self):
        # the game finds a unit's voice by its ruleset name (`u2050.Sabre` -> SabreVoiceSelect): a script name the ruleset lacks would never be heard
        rules = {e['id'] for e in json.load(open(sfx.RULES))['entries']}
        names = [u['name'] for fac in pack.FACTIONS for u in json.load(open(os.path.join(pack.SCRIPTS, f'{fac}.json')))['units']]
        names += [u['name'] for u in json.load(open(pack.SYNTH))['units']]
        self.assertGreater(len(names), 60)
        for n in names:
            self.assertIn('u2050.' + pack.stem(n), rules, n)

    def test_the_skin_block_is_an_empty_marker(self):
        events = os.path.join(os.path.dirname(__file__), '../../content/packs/u2050-audio/audio/events.json')
        if os.path.exists(events):
            self.assertEqual(json.load(open(events)).get('skin'), {})

    def test_takes_are_the_numbered_wavs_only_in_take_order(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'SabreVoiceSelect'))
            for f in ['SabreVoiceSelect_10.wav', 'SabreVoiceSelect_2.wav', 'SabreVoiceSelect_1.wet.wav', 'SabreVoiceSelect_1.raw0.argent_crew.abc.wav', 'SabreVoiceSelect_3.m4a', 'GlareVoiceSelect_1.wav']:
                open(os.path.join(d, 'SabreVoiceSelect', f), 'wb').close()
            self.assertEqual([os.path.basename(p) for p in pack.takes_of(d, 'SabreVoiceSelect')], ['SabreVoiceSelect_2.wav', 'SabreVoiceSelect_10.wav'])

    def test_unmanned_units_are_counted_from_the_synth_table(self):
        """With no takes at all, the build names each unmanned event as missing its 4/4/4/1 synth takes, as it does spoken ones."""
        with tempfile.TemporaryDirectory() as d, self.assertRaises(SystemExit) as e:
            pack.build(d, os.path.join(d, 'out'))
        msg = str(e.exception)
        for ev, n in [('DartVoiceSelect', 4), ('HaulerVoiceAttack', 4), ('TickVoiceCreate', 1)]:
            self.assertIn(f'{ev}: 0 takes, the script has {n}', msg)

    def test_the_music_table_makes_menu_setup_and_a_six_track_game_playlist(self):
        table = json.load(open(pack.MUSIC_TABLE))
        catalog = json.load(open(pack.LIBRARY_CATALOG))['items']
        events, tracks, problems = pack.music_plan(table, catalog, '/lib')
        self.assertEqual(problems, [])
        self.assertEqual({e['event']: e['files'] for e in events}['MusicMenu'], ['audio/music/electric_stream_180bpm.ogg'])
        self.assertEqual({e['event']: e['files'] for e in events}['MusicSetup'], ['audio/music/strange_experiments_80bpm.ogg'])
        self.assertEqual(len({e['event']: e['files'] for e in events}['MusicGame']), 6)  # the three default-off tracks are not in the event
        self.assertEqual(len(tracks), 13)  # every track is built, default-off ones too, and the three cuts (score loop, victory and defeat stings)
        self.assertEqual(tracks[0][0], '/lib/sound-library/music-tt-cyberpunk2/files/electric_stream_180bpm.ogg')
        by = {e['event']: e['files'] for e in events}
        self.assertEqual(by['MusicScore'], ['audio/music/score_test_subject_0.ogg'])
        self.assertEqual(by['MusicVictory'], ['audio/music/victory_jumping_cyborg.ogg'])  # a cut of a track that is also a game track gets its own file
        self.assertEqual(by['MusicDefeat'], ['audio/music/defeat_system_overload.ogg'])

    def test_victory_and_defeat_defaults_make_stings_events_that_stay_out_of_the_in_match_player(self):
        catalog = [{'id': 'x/a', 'name': 'a', 'path': 'p/a.ogg', 'duration': 10}, {'id': 'x/w', 'name': 'w', 'path': 'p/w.ogg', 'duration': 6}, {'id': 'x/l', 'name': 'l', 'path': 'p/l.ogg', 'duration': 7}]
        tk = lambda tid, cat, ctx, on: {'id': tid, 'catalog': cat, 'title': tid, 'contexts': ctx, 'defaultOn': on}
        table = {'tracks': [tk('a', 'x/a', ['menu', 'setup', 'game'], True), tk('w', 'x/w', ['victory'], False), tk('l', 'x/l', ['defeat'], False)],
                 'credits': {'x': {'artist': 'A', 'album': 'B', 'licence': 'CC0 1.0', 'licenceUrl': 'u', 'sourceUrl': 's', 'credit': None}},
                 'defaults': {'menu': ['a'], 'setup': ['a'], 'game': ['a'], 'score': [], 'victory': ['w'], 'defeat': ['l']}}
        events, tracks, problems = pack.music_plan(table, catalog, '/lib')
        self.assertEqual(problems, [])
        by = {e['event']: e['files'] for e in events}
        self.assertEqual(by['MusicVictory'], ['audio/music/w.ogg'])
        self.assertEqual(by['MusicDefeat'], ['audio/music/l.ogg'])
        self.assertEqual(len(tracks), 3)  # the stings are encoded too
        self.assertEqual([t['id'] for t in pack.music_meta(table, catalog)['tracks']], ['a'])  # gen.music/1 lists only the in-match player's tracks

    def test_a_music_track_the_catalogue_lacks_or_uses_twice_or_cannot_credit_is_a_problem(self):
        catalog = [{'id': 'x/a', 'name': 'a', 'path': 'p/a.ogg'}]
        mk = lambda tid, cat: {'id': tid, 'catalog': cat, 'title': tid, 'contexts': ['menu', 'game'], 'defaultOn': False}
        bad = {'tracks': [mk('a', 'x/a'), mk('a2', 'x/a'), mk('m', 'x/missing')], 'credits': {},
               'defaults': {'menu': ['a', 'nope'], 'setup': [], 'game': ['a'], 'score': []}}
        problems = ' | '.join(pack.music_plan(bad, catalog, '/lib')[2])
        self.assertIn('x/missing is not in the sound library catalogue', problems)
        self.assertIn('x/a is used twice', problems)
        self.assertIn('no credit entry for x', problems)
        self.assertIn('MusicSetup: no tracks', problems)
        self.assertIn('defaults.menu: nope is not a track', problems)
        self.assertIn('a: defaultOn must equal membership of defaults.game', problems)

    def test_a_default_for_a_context_the_track_does_not_list_is_a_problem(self):
        catalog = [{'id': 'x/a', 'name': 'a', 'path': 'p/a.ogg', 'duration': 10}]
        t = {'tracks': [{'id': 'a', 'catalog': 'x/a', 'title': 'A', 'contexts': ['game'], 'defaultOn': True}], 'credits': {'x': {}},
             'defaults': {'menu': ['a'], 'setup': ['a'], 'game': ['a'], 'score': []}}
        self.assertIn('defaults.menu: a does not list the menu context', ' | '.join(pack.music_plan(t, catalog, '/lib')[2]))

    def test_music_json_is_valid_gen_music_1_with_credits_durations_and_defaults(self):
        table = json.load(open(pack.MUSIC_TABLE))
        catalog = json.load(open(pack.LIBRARY_CATALOG))['items']
        doc = pack.music_meta(table, catalog)
        self.assertEqual(doc['format'], 'gen.music/1')
        self.assertEqual(len(doc['tracks']), 11)  # ten in the match player plus the score loop; the stings are events only
        by = {t['id']: t for t in doc['tracks']}
        self.assertEqual((by['score_test_subject_0']['file'], by['score_test_subject_0']['durationS'], by['score_test_subject_0']['contexts']), ('audio/music/score_test_subject_0.ogg', 44, ['score']))
        self.assertEqual(doc['defaults']['score'], ['score_test_subject_0'])
        self.assertNotIn('victory_jumping_cyborg', by)
        j = by['jumping_cyborg']
        self.assertEqual((j['file'], j['title'], j['artist'], j['album'], j['licence'], j['durationS'], j['contexts'], j['defaultOn']),
                         ('audio/music/jumping_cyborg_110bpm.ogg', 'Jumping Cyborg', 'Alexander Ehlers', 'T&T Free Cyberpunk Pack 2', 'CC0 1.0', 264, ['game'], True))
        self.assertEqual((j['licenceUrl'], j['sourceUrl'], j['credit']), ('https://creativecommons.org/publicdomain/zero/1.0/', 'https://opengameart.org/content/t-t-free-cyberpunk-pack-2', None))
        self.assertFalse(by['ai_fight']['defaultOn'])  # solar.io rated it 3: available, not on by default
        self.assertIn('game', by['electric_stream']['contexts'])  # the menu track may also be picked in a match
        self.assertFalse(by['electric_stream']['defaultOn'])
        self.assertEqual(doc['defaults']['menu'], ['electric_stream'])
        self.assertEqual(len(doc['defaults']['game']), 6)
        for t in doc['tracks']:
            for k in ('id', 'file', 'title', 'artist', 'licence', 'durationS', 'contexts', 'defaultOn'):
                self.assertTrue(k in t and t[k] not in (None, ''), (t['id'], k))
            self.assertGreater(t['durationS'], 30)

    def test_the_committed_pack_music_json_matches_the_table(self):
        committed = json.load(open(os.path.join(os.path.dirname(pack.MUSIC_TABLE), '..', '..', '..', 'content/packs/u2050-audio/audio/music.json')))
        self.assertEqual(committed, pack.music_meta(json.load(open(pack.MUSIC_TABLE)), json.load(open(pack.LIBRARY_CATALOG))['items']))

    def test_music_gain_reaches_the_target_from_either_side(self):
        self.assertEqual(pack.music_gain_db(-7.7, -16), -8.3)
        self.assertEqual(pack.music_gain_db(-24.0, -16), 8.0)

    def test_a_loud_stereo_track_comes_out_stereo_opus_at_the_target_loudness(self):
        with tempfile.TemporaryDirectory() as d:
            src, dst = os.path.join(d, 'loud.wav'), os.path.join(d, 'loud.ogg')
            n = 44100 * 6
            t = np.arange(n) / 44100
            left, right = 0.95 * np.sin(2 * np.pi * 220 * t), 0.9 * np.sin(2 * np.pi * 330 * t)  # near full scale, two channels
            with wave.open(src, 'wb') as w:
                w.setnchannels(2); w.setsampwidth(2); w.setframerate(44100)
                w.writeframes((np.stack([left, right], 1) * 32767).astype('<i2').tobytes())
            enc = json.load(open(pack.MUSIC_TABLE))['encode']
            r = pack.encode_music(src, dst, enc)
            self.assertGreater(r['before'][0], -8)
            self.assertAlmostEqual(r['after'][0], enc['targetLufs'], delta=0.8)
            self.assertLessEqual(r['after'][1], enc['truePeakCeilingDb'] + 0.3)
            probe = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', dst], capture_output=True, text=True, check=True).stdout)['streams'][0]
            self.assertEqual((probe['codec_name'], probe['channels']), ('opus', 2))

    def test_credits_name_the_music_pack_and_the_tracks_it_holds(self):
        table = json.load(open(pack.MUSIC_TABLE))
        c = pack.credits(None, {'music-tt-cyberpunk2': ['Jumping Cyborg', 'AI Fight']}, table['credits'])
        self.assertIn('T&T Free Cyberpunk Pack 2** by Alexander Ehlers (tricksntraps), CC0 1.0', c)
        self.assertIn('AI Fight, Jumping Cyborg', c)

    def test_a_credit_the_licence_requires_is_written_into_the_credits(self):
        c = pack.credits(None, {'x': ['T']}, {'x': {'album': 'Al', 'artist': 'Ar', 'licence': 'CC BY 4.0', 'sourceUrl': 'https://s', 'credit': 'Music by Ar (CC BY 4.0)'}})
        self.assertIn('Music by Ar (CC BY 4.0)', c)


class TreadLayer(unittest.TestCase):
    """The procedural tread clatter in the MoveTracked loop: audible, repeatable, and periodic so it wraps with the engine."""
    LENGTH = 4.82

    def spec(self):
        recipe = json.loads(movement_pack.RECIPE.read_text())
        return next(r for r in recipe['loops'] if r['event'] == 'MoveTracked')['tread']

    def render(self, spec):
        graph = movement_pack.tread_layer(spec, self.LENGTH).replace('[tread]', '[out]')
        out = subprocess.run(['ffmpeg', '-v', 'error', '-filter_complex', graph, '-map', '[out]', '-f', 's16le', '-ac', '1', '-ar', '48000', '-'],
                             check=True, capture_output=True).stdout
        return np.frombuffer(out, '<i2') / 32768

    def test_clatter_is_rhythmic_repeatable_and_wraps(self):
        spec = self.spec()
        x = self.render(spec)
        self.assertEqual(len(x), round(self.LENGTH * 48000))
        self.assertTrue(np.array_equal(x, self.render(spec)))
        period = self.LENGTH / spec['clanks']
        n = round(period * 48000)
        hits = np.abs(x[:n * spec['clanks']]).reshape(spec['clanks'], n)
        self.assertGreater(float(hits.max()), 0.05)
        self.assertTrue(np.all(hits[:, :n // 8].max(axis=1) > 5 * hits[:, -n // 8:].max(axis=1)))  # every hit decays before the next
        self.assertLess(float(np.abs(x[-48:]).max()), 0.01)
        self.assertLess(float(np.abs(x[:2]).max()), 0.01)  # the first hit starts from zero
        with_seed = self.render(dict(spec, seed=spec['seed'] + 1))
        self.assertFalse(np.array_equal(x, with_seed))


class Unmanned(unittest.TestCase):
    """tools/audio/unmanned.py: the synth table names only template-mapped units and gives every take its own seed."""

    def test_table_covers_the_eight_unmanned_units_with_distinct_seeds(self):
        table = json.load(open(unmanned.TABLE))
        names = [u['name'] for u in table['units']]
        self.assertEqual(sorted(names), sorted(['Mason', 'Dart', 'Kite', 'Shrike', 'Shade', 'Kestrel', 'Hauler', 'Tick']))
        todo = unmanned.takes(table)
        self.assertEqual(len(todo), 8 * 13)
        self.assertEqual(len({t['seed'] for t in todo}), len(todo))
        self.assertIn({'event': 'DartVoiceSelect', 'take': 1, 'route': 'Synth', 'recipe': 'drone_chirp', 'kind': 'select', 'pitch': 1.0, 'seed': 2001}, todo)


class Sfx(unittest.TestCase):
    """The weapon and death recipes (tools/audio/sfx.py) and the table that assigns them (docs/skins/2050/sfx.json)."""

    def test_every_recipe_makes_a_bounded_finite_sound_and_is_deterministic(self):
        for name in sfx.WEAPONS:
            with self.subTest(name):
                a, b = sfx.render_weapon(name, 11), sfx.render_weapon(name, 11)
                np.testing.assert_array_equal(a, b)
                self.assertTrue(np.all(np.isfinite(a)))
                self.assertGreater(np.sqrt(np.mean(a ** 2)), 1e-3)
                self.assertLess(len(a) / sfx.RATE, 4.0)

    def test_every_pool_kind_renders(self):
        for kind in sfx.DIE_KINDS:
            with self.subTest(kind):
                x = sfx.render_die(kind, 3)
                self.assertTrue(np.all(np.isfinite(x)))
                self.assertGreater(np.max(np.abs(x)), 0.01)

    def test_a_burst_has_its_shots(self):
        x = np.abs(sfx.render_weapon('rifle_auto', 5))  # five shots
        hop = sfx.RATE // 200
        env = np.array([x[i:i + hop].max() for i in range(0, len(x) - hop, hop)])
        rises = np.flatnonzero((env[1:] > 0.4 * env.max()) & (env[:-1] < 0.4 * env.max()))
        self.assertGreaterEqual(len(rises), 4)

    def test_the_table_names_real_recipes_pools_and_ruleset_units(self):
        t = sfx.table()
        rules = {e['id'] for e in json.load(open(sfx.RULES))['entries']}
        self.assertNotIn('replaceEvents', t)  # Zero Hour's combat events are not re-pointed: the Zero Hour game keeps its own sounds
        for u in t['units']:
            self.assertIn('u2050.' + u['name'].replace(' ', ''), rules, u['name'])
            if u['weapon']:
                self.assertIn(u['weapon'], sfx.WEAPONS, u['name'])
            if u['die']:
                self.assertIn(u['die'], sfx.DIE_KINDS, u['name'])
        for ev, kind in t['genericEvents'].items():
            self.assertTrue(ev.startswith('gen.sound.') or ev == 'BuildingDie', ev)  # engine-neutral ids the generic look plays (tools/world/make-generic-look.ts), and the structure death
            self.assertIn(kind, sfx.DIE_KINDS, ev)
        self.assertEqual(t['genericEvents']['gen.sound.Die.Vehicle'], 'heavy')
        self.assertEqual(t['genericEvents']['BuildingDie'], 'building')

    def test_pool_event_names(self):
        self.assertEqual(sfx.die_pool('heavy'), 'DiePoolHeavy')
        self.assertEqual(sfx.die_pool('impactLight'), 'DiePoolImpactLight')


class Library(unittest.TestCase):
    """The audio library catalogue (tools/audio/library.py): how a sound is filed and rated."""
    R = 48000

    def m(self, y):
        return library.measure(np.asarray(y, dtype=np.float32), self.R, self.R, 1)

    def decay(self, seconds=0.6, freq=900.0, amp=0.8):
        t = np.arange(int(seconds * self.R)) / self.R
        rng = np.random.default_rng(1)
        x = np.exp(-t * 12) * (np.sin(2 * np.pi * freq * t) + 0.3 * rng.standard_normal(t.size))
        return amp * x / np.abs(x).max()

    def test_a_name_beats_the_classifier(self):
        hits = library.keyword_hits('Foosteps/Mecha FOOTSTEP 9')
        self.assertEqual(hits[0], ('mech', 'footstep'))
        self.assertEqual(library.keyword_hits('Mecha SOUND SOURCE 12'), [])  # a pack's name alone says nothing: the classifier decides
        self.assertEqual(library.keyword_hits('Audio/footstep_concrete_001')[0], ('infantry', 'footsteps'))  # people, not mechs
        self.assertEqual(library.keyword_hits('qubodup-rts_warsounds_v2/artil/artil.select')[0], ('voice-other', 'radio'))
        # CLAP is sure it is a teleport; the file says footstep, so footstep it is
        scores = np.zeros(len(library.PROMPTS))
        scores[[i for i, p in enumerate(library.PROMPTS) if p[1] == 'teleport'][0]] = 1.0
        c, s, conf, labels = library.combine(scores, hits)
        self.assertEqual((c, s), ('mech', 'footstep'))
        self.assertEqual(labels[0]['subcategory'], 'teleport')  # the page still shows what the model heard
        # no name to go on: the classifier decides
        self.assertEqual(library.combine(scores, [])[:2], ('ability', 'teleport'))

    def test_clean_sound_rates_five_and_faults_cost_points(self):
        clean = self.decay()
        r, why = library.rate(self.m(clean), 'sfx', False)
        self.assertEqual(r, 5, why)
        clipped = np.clip(clean * 4, -1, 1)
        r2, why2 = library.rate(self.m(clipped), 'sfx', False)
        self.assertLess(r2, 5); self.assertIn('clipping', why2)
        cut = np.concatenate([np.zeros(10), 0.8 * np.sin(np.arange(int(0.5 * self.R)) / self.R * 2 * np.pi * 300)])  # stops at full level
        self.assertIn('ends abruptly', library.rate(self.m(cut), 'sfx', False)[1])
        self.assertNotIn('ends abruptly', library.rate(self.m(cut), 'sfx', True)[1])  # a loop is meant to stop mid-sound

    def test_gaps_between_words_are_not_a_noise_floor_but_hiss_is(self):
        burst = self.decay(0.3)
        words = np.concatenate([burst, np.zeros(int(0.2 * self.R)), burst, np.zeros(int(0.2 * self.R))])
        self.assertNotIn('noise floor', library.rate(self.m(words), 'voice', False)[1])
        hiss = words + 0.03 * np.random.default_rng(2).standard_normal(words.size)
        self.assertIn('noise floor', library.rate(self.m(hiss), 'voice', False)[1])

    def test_band_limited_sound_is_called_lo_fi(self):
        rng = np.random.default_rng(3)
        x = rng.standard_normal(self.R) * np.exp(-np.arange(self.R) / self.R * 6)
        spec = np.fft.rfft(x)
        spec[int(5000 / (self.R / 2) * spec.size):] = 0  # nothing above 5 kHz
        lo = np.fft.irfft(spec, x.size)
        lo = 0.8 * lo / np.abs(lo).max()
        self.assertIn('lo-fi', library.rate(self.m(lo), 'sfx', False)[1])
        full = 0.8 * x / np.abs(x).max()
        self.assertNotIn('lo-fi', library.rate(self.m(full), 'sfx', False)[1])

    def test_waveform_is_64_peaks_scaled_to_one(self):
        w = library.waveform(np.concatenate([np.zeros(1000), np.ones(10) * 0.5, np.zeros(5000)]))
        self.assertEqual(len(w), 64)
        self.assertEqual(max(w), 1.0)
        self.assertEqual(w[-1], 0.0)

    def test_shipped_voice_takes_are_listed_with_their_line(self):
        with tempfile.TemporaryDirectory() as lib:
            d = os.path.join(lib, 'threat-command-audio/voices-2050/WardenVoiceSelect')
            os.makedirs(d)
            for f in ('WardenVoiceSelect_1.wav', 'WardenVoiceSelect_1.m4a', 'notes.txt'):
                open(os.path.join(d, f), 'wb').close()
            items = library.scan(lib)
        self.assertEqual([i['id'] for i in items], ['tc-voices/WardenVoiceSelect/WardenVoiceSelect_1'])
        v = items[0]
        self.assertEqual(v['fixed'], ('voice-unit', 'select'))
        self.assertEqual(v['voice']['faction'], 'Argent')
        self.assertEqual(v['voice']['text'], "Frame's warm. Go ahead.")

    def test_our_weapon_takes_are_filed_by_their_recipe(self):
        with tempfile.TemporaryDirectory() as lib:
            d = os.path.join(lib, 'threat-command-audio/sfx-2050')
            os.makedirs(os.path.join(d, 'LancerWeapon'))
            os.makedirs(os.path.join(d, 'DiePoolAir'))
            json.dump([{'event': 'LancerWeapon', 'recipe': 'missile', 'takes': 1}], open(os.path.join(d, 'manifest.json'), 'w'))
            open(os.path.join(d, 'LancerWeapon/LancerWeapon_1.wav'), 'wb').close()
            open(os.path.join(d, 'DiePoolAir/DiePoolAir_1.wav'), 'wb').close()
            got = {i['id']: i['fixed'] for i in library.scan(lib)}
        self.assertEqual(got['tc-sfx/LancerWeapon/LancerWeapon_1'], ('weapon-explosive', 'missile'))
        self.assertEqual(got['tc-sfx/DiePoolAir/DiePoolAir_1'], ('death', 'aircraft'))

    def test_every_source_can_ship_in_the_open_repo(self):
        # solar.io, 2026-10-23: "if something isn't shippable remove it"
        self.assertEqual([x['id'] for x in library.SOURCES if not x['shippable']], [])
        for x in library.SOURCES:
            self.assertRegex(x['licence'], r'^(CC0|CC-BY [34]\.0|Own)', x['id'])

    def test_every_cc_by_source_records_a_credit_line_and_a_page(self):
        by = [x for x in library.SOURCES if x['licence'].startswith('CC-BY')]
        self.assertGreaterEqual(len(by), 5)  # the check must have sources to look at
        for x in by:
            self.assertTrue((x.get('credit') or '').strip(), x['id'])
            self.assertRegex(x.get('url') or '', r'^https://', x['id'])

    def test_takes_of_one_sound_are_one_family(self):
        a = dict(id='tc-sfx/SabreWeapon/SabreWeapon_1'); b = dict(id='tc-sfx/SabreWeapon/SabreWeapon_2')
        c = dict(id='kenney-scifi/laserLarge_001'); d = dict(id='kenney-scifi/laserLarge_002')
        self.assertEqual(library.family(a), library.family(b))
        self.assertEqual(library.family(c), library.family(d))
        self.assertNotEqual(library.family(a), library.family(c))


class Hits(unittest.TestCase):
    """sfx.py: a struck object's own hit sound, by its class and size (solar.io, 2026-10-25: a tank, a building and a soldier sounded alike)."""

    def test_classes_from_the_ruleset(self):
        cls = {n: c for n, c, _ in sfx.hit_targets()}
        self.assertEqual(cls['Sabre'], 'armour')      # tracked: a tank
        self.assertEqual(cls['Dart'], 'vehicle')      # wheels
        self.assertEqual(cls['Warden'], 'infantry')
        self.assertEqual(cls['CommandHub'], 'structure')
        self.assertEqual(cls['Comet'], 'aircraft')
        self.assertNotIn('RebuildHole', cls)  # the marker a destroyed building leaves: nothing to strike

    def test_bigger_is_deeper_and_the_footprint_has_a_floor(self):
        self.assertLess(sfx.hit_pitch('armour', 32), sfx.hit_pitch('armour', 16))
        self.assertLess(sfx.hit_pitch('structure', 60), sfx.hit_pitch('structure', 10))
        size = {n: r for n, _, r in sfx.hit_targets()}
        self.assertGreaterEqual(size['Bandit'], 10)  # its model's radius is 2

    def test_the_small_arms_impact_has_no_metal_ring(self):
        x = sfx.render_die('impactLight', 7001)
        spec = np.abs(np.fft.rfft(x)) ** 2
        f = np.fft.rfftfreq(len(x), 1 / sfx.RATE)
        self.assertLess(spec[f > 3000].sum() / spec.sum(), 0.05)  # the old clank had about 45 % of its power above 3 kHz


def ring_of(x, lo=600, hi=4000):
    """(prominence in dB over the spectral floor, seconds to fall 20 dB) of the strongest narrow partial between lo and hi Hz: how a struck metal
    rings. A plate gives a broad smear (about 10 dB, in the 0.1 s a thump lasts); an anvil or a bell a spike 40 dB and more that rings on."""
    from scipy import signal
    x = np.asarray(x, dtype=np.float64)
    on = int(np.argmax(np.abs(x) > 0.1 * np.abs(x).max()))
    f, p = signal.welch(x[on + sfx.n(0.03): on + sfx.n(0.5)], sfx.RATE, nperseg=4096, noverlap=3072)
    db = 10 * np.log10(p + 1e-14)
    prom = db - signal.medfilt(db, 41)
    i = int(np.argmax(np.where((f > lo) & (f < hi), prom, -99)))
    f2, _, z = signal.stft(x[on:], sfx.RATE, nperseg=4096, noverlap=4096 - 256)
    k = int(np.argmin(np.abs(f2 - f[i])))
    env = (np.abs(z[max(k - 2, 0):k + 3]) ** 2).sum(0)
    peak = int(env.argmax())
    below = np.flatnonzero(env[peak:] < env[peak] * 1e-2)
    return float(prom[i]), (int(below[0]) if len(below) else len(env) - peak) * 256 / sfx.RATE


class ArmourHits(unittest.TestCase):
    """A tank's hit has no anvil in it (solar.io, 2026-10-25: "remove anything that has the anvil sound"): no bell ring pitched down under it, and no
    metal clang, which spikes at a partial of its own; the plates do not."""

    def armour(self):
        return [(n, r) for n, c, r in sfx.hit_targets() if c == 'armour']

    def test_the_tank_class_exists_and_is_not_just_one_unit(self):
        self.assertGreater(len(self.armour()), 10)

    def test_no_bell_and_no_metal_clang_is_drawn_for_any_tank(self):
        with tempfile.TemporaryDirectory() as lib, mock.patch.object(sfx, 'LIB', lib), mock.patch.dict(sfx._CACHE, {}, clear=True):
            files = {f for fs in sfx.HIT_MATERIAL.values() for f in fs} | {f'{sfx._IM}/impactBell_heavy_00{i}.ogg' for i in range(5)}
            files |= {f'{sfx._IM}/impactMetal_heavy_00{i}.ogg' for i in range(5)}  # a library that has every one, so a stray draw would find it
            for rel in files:
                os.makedirs(os.path.dirname(os.path.join(lib, rel)), exist_ok=True)
                tone(os.path.join(lib, rel), 0.5, freq=300, amp=0.7)
            sfx.USED.clear()
            for slot, (name, radius) in enumerate(self.armour()):
                for take in (1, 2, 3):
                    self.assertIsNotNone(sfx.hit_sound('armour', radius, slot, take), name)
            used = sorted(sfx.USED)
            self.assertGreater(len(used), 3)  # the plates are drawn on
            for rel in used:
                self.assertNotIn('impactBell', rel)
                self.assertNotIn('impactMetal', rel)

    @unittest.skipUnless(os.path.exists(os.path.join(sfx.LIB, sfx.HIT_MATERIAL['armour'][0])), 'the sound library is not here')
    def test_no_tank_hit_has_a_ringing_partial(self):
        rings = [ring_of(sfx.hit_sound('armour', radius, slot, take)) for slot, (_, radius) in enumerate(self.armour()) for take in (1, 2, 3)]
        self.assertEqual(len(rings), 3 * len(self.armour()))
        self.assertLess(max(r[0] for r in rings), 25)  # the plates' strongest peak is 6 to 10 dB over the floor; a metal clang's is 42 to 57
        # and the check can tell: the same hit made of the old clangs spikes
        clang = f'{sfx._IM}/impactMetal_heavy_001.ogg'
        with mock.patch.dict(sfx.HIT_MATERIAL, {'armour': [clang]}):
            self.assertGreater(ring_of(sfx.hit_sound('armour', 18, 0, 1))[0], 40)


class InterceptorReference(unittest.TestCase):
    """solar.io rated the Interceptor's take 1 a 4, the one rocket sound he liked (2026-10-25): the other rockets are built on it, and its own takes are
    the reference. The digest is of the three WAV files as the build writes them (the recordings decoded by ffmpeg, so a changed ffmpeg or library
    shows here too: say so rather than re-pin it blindly)."""

    DIGEST = '159f853b417ee00ec0e7d1026102d1696f8677554910a3b1d6a97c4279cb63c0'

    @unittest.skipUnless(all(os.path.exists(os.path.join(sfx.LIB, rel)) for rel, _ in sfx.LAUNCH_LAYERS.values()), 'the sound library is not here')
    def test_the_interceptors_three_takes_are_unchanged(self):
        import hashlib
        h = hashlib.sha256()
        slot = sfx.ROCKET_UNITS.index('Interceptor')
        with tempfile.TemporaryDirectory() as d:
            for take in (1, 2, 3):
                path = os.path.join(d, f'{take}.wav')
                synth.write_wav(path, sfx.render_weapon('missile', sum(map(ord, 'Interceptor')) * 100 + take, slot), peak_db=-1.0)
                with open(path, 'rb') as f:
                    h.update(f.read())
        self.assertEqual(h.hexdigest(), self.DIGEST)


class RecordedLayers(unittest.TestCase):
    """sfx.py: real recordings under the weapon recipes, a different one per unit, and the pack's credits for them."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.lib = self.tmp.name
        self.saved = (sfx.LIB, dict(sfx._CACHE))
        sfx.LIB = self.lib
        sfx._CACHE.clear()
        for rel in sfx.POOLS['semi_rifle'][:2]:  # two of the carbine pool's rifles
            os.makedirs(os.path.dirname(os.path.join(self.lib, rel)), exist_ok=True)
            tone(os.path.join(self.lib, rel), 0.3, freq=300 if '15' in rel else 900, amp=0.8)

    def tearDown(self):
        sfx.LIB, cache = self.saved
        sfx._CACHE.clear(); sfx._CACHE.update(cache)
        self.tmp.cleanup()

    def table(self, units):
        path = os.path.join(self.lib, 'sfx.json')
        json.dump({'weaponTakes': 1, 'dieTakes': 1, 'units': units}, open(path, 'w'))
        return path

    def test_units_sharing_a_recipe_get_different_recordings(self):
        out = os.path.join(self.lib, 'out')
        with mock.patch.object(sfx, 'DIE_KINDS', ()):
            sfx.build(out, self.table([{'name': 'Alpha', 'weapon': 'carbine'}, {'name': 'Beta', 'weapon': 'carbine'}]))
        m = {e['event']: e for e in json.load(open(os.path.join(out, 'manifest.json')))}
        self.assertEqual(m['AlphaWeapon']['recordings'], [sfx.POOLS['semi_rifle'][0]])
        self.assertEqual(m['BetaWeapon']['recordings'], [sfx.POOLS['semi_rifle'][1]])
        a, b = read(os.path.join(out, 'AlphaWeapon/AlphaWeapon_1.wav'))[3], read(os.path.join(out, 'BetaWeapon/BetaWeapon_1.wav'))[3]
        self.assertGreater(np.abs(a[: min(len(a), len(b))] - b[: min(len(a), len(b))]).mean(), 0.01)

    def test_without_the_library_the_recipe_plays_alone(self):
        sfx.LIB = os.path.join(self.lib, 'nowhere'); sfx._CACHE.clear()
        sfx.USED.clear()
        x = sfx.render_weapon('carbine', 5, 0)
        self.assertEqual(sfx.USED, set())
        self.assertTrue(np.allclose(x[:1000], sfx.fit(sfx.WEAPONS['carbine'](np.random.default_rng(5)), 1.6)[:1000]))

    def test_a_take_ends_where_it_dies_away_and_never_past_its_cap(self):
        t = np.arange(sfx.n(5.0)) / sfx.RATE
        x = np.sin(2 * np.pi * 200 * t) * np.exp(-t * 3)
        y = sfx.fit(x, 1.6)
        self.assertEqual(len(y), sfx.n(1.6))
        self.assertLess(abs(y[-1]), 1e-3)
        quiet = np.concatenate([x[: sfx.n(0.5)], np.zeros(sfx.n(2.0))])
        self.assertLess(len(sfx.fit(quiet, 3.0)), sfx.n(0.7))

    def test_pack_credits_name_every_used_pack_and_refuse_an_unknown_one(self):
        d = os.path.join(self.lib, 'takes')
        os.makedirs(d)
        json.dump([{'event': 'SabreWeapon', 'recordings': ['oga-jc-scifi-vol1/files/x.wav']},
                   {'event': 'WardenWeapon', 'recordings': ['oga-firearms/files/y.wav']}], open(os.path.join(d, 'manifest.json'), 'w'))
        c = pack.credits(d)
        self.assertIn('JC Sounds, CC BY 4.0', c)
        self.assertIn('SabreWeapon', c)
        self.assertIn('Free Firearm Sound Library', c)
        json.dump([{'event': 'XWeapon', 'recordings': ['mystery-pack/z.wav']}], open(os.path.join(d, 'manifest.json'), 'w'))
        with self.assertRaises(SystemExit):
            pack.credits(d)


def spectrum_share(x, lo, hi):
    """The share of a sound's energy between lo and hi Hz."""
    S = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / sfx.RATE)
    return float(S[(f >= lo) & (f < hi)].sum() / S.sum())


def onsets(x, frac=0.4):
    """How many times the envelope rises through `frac` of its peak: the rounds of a burst."""
    hop = sfx.RATE // 200
    env = np.array([np.abs(x[i:i + hop]).max() for i in range(0, len(x) - hop, hop)])
    return len(np.flatnonzero((env[1:] > frac * env.max()) & (env[:-1] < frac * env.max()))) + int(env[0] > frac * env.max())


class WeakWeapons(unittest.TestCase):
    """The sounds a classifier heard as something else (2026-10-25): the sweeper's spray read as a UI click, the rockets as lasers, and two pairs of
    units (Wraith and Vesper, Dart and Lookout) came out near-identical."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = (sfx.LIB, dict(sfx._CACHE))
        sfx.LIB = self.tmp.name
        sfx._CACHE.clear()

    def tearDown(self):
        sfx.LIB, cache = self.saved
        sfx._CACHE.clear(); sfx._CACHE.update(cache)
        self.tmp.cleanup()

    def library(self, rels):
        for k, rel in enumerate(rels):
            os.makedirs(os.path.dirname(os.path.join(self.tmp.name, rel)), exist_ok=True)
            tone(os.path.join(self.tmp.name, rel), 3.0, freq=200 + 130 * k, amp=0.7)

    def test_the_spray_hiss_is_broadband_not_a_top_octave_tick(self):
        x = sfx.render_weapon('spray', 3)
        self.assertGreater(spectrum_share(x, 900, 3000), 0.12)  # the old hiss sat at 2.5 to 9 kHz and put 90% of its energy above 3 kHz
        self.assertLess(spectrum_share(x, 3000, 24000), 0.88)

    def test_the_spray_has_droplets_and_the_wet_sprayer_has_more(self):
        rng = np.random.default_rng(1)
        self.assertGreater(onsets(sfx.droplets(rng, sfx.n(1.0), 100), 0.2), 40)
        self.assertEqual(float(np.abs(sfx.droplets(rng, sfx.n(1.0), 0)).max()), 0.0)
        plain, wet = sfx.WEAPONS['spray'](np.random.default_rng(4)), sfx.WEAPONS['spray_wet'](np.random.default_rng(4))
        self.assertGreater(len(wet), len(plain))
        self.assertGreater(spectrum_share(sfx.droplets(np.random.default_rng(2), sfx.n(1.2), 900), 1800, 6500), 0.5)
        # the droplets are in the shot: take them out and its top octave goes missing
        with mock.patch.object(sfx, 'droplets', lambda rng, length, per_second, **kw: np.zeros(length)):
            dry = sfx.WEAPONS['spray'](np.random.default_rng(4))
        self.assertNotEqual(float(np.abs(dry - plain[:len(dry)]).max()), 0.0)

    ROCKET_RECIPES = ('rocket', 'missile', 'salvo', 'rocket_pods')

    def rocket_units(self):
        """(name, recipe, slot) of every rocket-family unit, slotted as sfx.build does."""
        return [(u['name'], u['weapon'], slot) for slot, u in enumerate(u for u in sfx.table()['units'] if u.get('weapon') in self.ROCKET_RECIPES)]

    def test_rocket_slots_follow_the_table_and_the_interceptor_is_the_reference(self):
        units = self.rocket_units()
        self.assertEqual([n for n, _, _ in units], list(sfx.ROCKET_UNITS))  # a unit added or moved in sfx.json shifts every voice after it
        self.assertEqual(len(sfx.ROCKET_VOICES), len(units))
        self.assertEqual(sfx.ROCKET_VOICES[sfx.ROCKET_UNITS.index('Interceptor')], sfx.rocket_voice(0.94))  # its takes must not change
        self.assertEqual(len({tuple(sorted(v.items())) for v in sfx.ROCKET_VOICES}), len(units))  # no two units on the same voice

    def test_every_rocket_unit_has_its_own_take_of_the_same_two_layers(self):
        self.library([rel for rel, _ in sfx.LAUNCH_LAYERS.values()])
        takes = []
        for name, recipe, slot in self.rocket_units():
            sfx.USED.clear()
            takes.append(sfx.render_weapon(recipe, 9, slot))
            self.assertEqual(sfx.USED, {rel for rel, _ in sfx.LAUNCH_LAYERS.values()}, name)  # the thruster and the pass-by, whatever the recipe
            self.assertGreater(len(takes[-1]) / sfx.RATE, 1.2, name)  # a burn, not a click
        for a in range(len(takes)):
            for b in range(a + 1, len(takes)):
                m = min(len(takes[a]), len(takes[b]))
                self.assertGreater(np.abs(takes[a][:m] - takes[b][:m]).mean(), 1e-3, (a, b))

    def test_every_rocket_ends_on_the_pass_bys_recede(self):
        # a pass-by recording that sits at 300 Hz as it comes on and moves to 1500 Hz after 2 s, standing for the recede: the wind-like end solar.io
        # liked in the Interceptor's take 1. A unit whose window stops short of it loses the end of the sound.
        rel_jet, rel_pass = sfx.LAUNCH_LAYERS['jet'][0], sfx.LAUNCH_LAYERS['pass'][0]
        self.library([rel_jet])
        os.makedirs(os.path.dirname(os.path.join(self.tmp.name, rel_pass)), exist_ok=True)
        t = np.arange(sfx.n(4.0)) / sfx.RATE
        y = np.where(t < 2.0, np.sin(2 * np.pi * 300 * t), np.sin(2 * np.pi * 1500 * t)) * 0.6
        with wave.open(os.path.join(self.tmp.name, rel_pass), 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(sfx.RATE)
            w.writeframes((y * 32767).astype('<i2').tobytes())
        for name, recipe, slot in self.rocket_units():
            voices = tuple(dict(v, air=0.0) for v in sfx.ROCKET_VOICES)  # no wind noise of our own in that band
            with mock.patch.object(sfx, 'ROCKET_VOICES', voices):
                x = sfx.render_weapon(recipe, 9, slot)
            late = x[int(len(x) * 0.55):]
            self.assertGreater(spectrum_share(late, 1000, 2300), 0.1, name)

    def test_a_volley_launches_count_rockets_gap_apart(self):
        rel = sfx.LAUNCH_LAYERS['jet'][0]
        layer = lambda key, start, seconds, pitch, tail: (  # noqa: E731  one click per rocket, silence for the long bed
            np.concatenate([[1.0], np.zeros(sfx.n(seconds) - 1)]) if key == 'jet' and seconds == 0.7 else np.zeros(sfx.n(seconds)))
        for count, gap in ((3, 0.2), (7, 0.12)):
            with mock.patch.object(sfx, '_layer', layer):
                x = sfx.volley_body(sfx.rocket_voice(1.0, count=count, gap=gap, air=0.0), np.random.default_rng(3))
            at = np.flatnonzero(np.abs(x) > 0.5) / sfx.RATE
            self.assertEqual(len(at), count)
            self.assertAlmostEqual(float(at[0]), 0.0, places=3)
            for i in range(1, count):  # each rocket one gap after the last, give or take the 15% the spacing is jittered by
                self.assertTrue(0.8 * i * gap < at[i] < 1.2 * i * gap, (i, at[i]))

    def test_the_rocket_without_the_library_plays_its_recipe_alone(self):
        sfx.USED.clear()
        for recipe in ('rocket', 'missile', 'salvo', 'rocket_pods'):
            x = sfx.render_weapon(recipe, 5, 0)
            self.assertTrue(np.allclose(x[:1000], sfx.fit(sfx.WEAPONS[recipe](np.random.default_rng(5)), sfx.MAX_LEN.get(recipe, 1.6))[:1000]), recipe)
        self.assertEqual(sfx.USED, set())

    def test_the_table_gives_each_near_identical_pair_different_recipes(self):
        t = {u['name']: u['weapon'] for u in sfx.table()['units']}
        self.assertNotEqual(t['Wraith'], t['Vesper'])
        self.assertNotEqual(t['Dart'], t['Lookout'])
        users = [u['weapon'] for u in sfx.table()['units']]
        for name in ('Wraith', 'Vesper', 'Dart', 'Lookout'):  # each owns its recipe: no other unit's sound is the same sound
            if name != 'Wraith':
                self.assertEqual(users.count(t[name]), 1, name)
        self.assertGreater(users.count(t['Wraith']), 0)
        for recipe in (t['Wraith'], t['Vesper'], t['Dart'], t['Lookout'], t['Sweeper'], t['Mire']):
            self.assertIn(recipe, sfx.WEAPONS)
        # a unit moving to a new recipe must not move the recordings of the units still on the shared pool
        for recipe in ('lmg_light', 'lmg_heavy'):
            self.assertEqual(sfx.LAYER_POOL[recipe], sfx.LAYER_POOL['lmg'])
        for recipe in ('suppressed_bright',):
            self.assertEqual(sfx.LAYER_POOL[recipe], sfx.LAYER_POOL['suppressed'])
        self.assertEqual(sfx.LAYER_POOL['spray_wet'], 'spray')

    def test_the_light_and_heavy_machine_guns_differ_in_rate_and_weight(self):
        light, heavy = sfx.WEAPONS['lmg_light'](np.random.default_rng(3)), sfx.WEAPONS['lmg_heavy'](np.random.default_rng(3))
        self.assertGreaterEqual(onsets(light), 7)
        self.assertLessEqual(onsets(heavy), 6)
        self.assertGreater(spectrum_share(light, 2500, 24000), 0.15)  # the clean one is bright (0.26 as built; the shared lmg is 0.09)
        self.assertLess(spectrum_share(heavy, 2500, 24000), 0.08)  # the industrial one is dull (0.025)

    def test_the_two_suppressed_pistols_draw_different_guns_and_the_bright_one_is_brighter(self):
        rels = sfx.POOLS['pistol']
        self.library(rels)
        sfx.USED.clear(); heavy = sfx.render_weapon('suppressed', 6, 0); used_heavy = set(sfx.USED)
        sfx.USED.clear(); bright = sfx.render_weapon('suppressed_bright', 6, 1); used_bright = set(sfx.USED)
        self.assertEqual(used_heavy, {rels[0]})
        self.assertEqual(used_bright, {rels[3]})
        self.assertGreater(spectrum_share(bright, 2500, 24000), spectrum_share(heavy, 2500, 24000))
        self.assertGreater(len(heavy) / sfx.RATE, 0.45)  # a quarter second dry is a click to a classifier: it has a room round it
        self.assertGreater(len(bright) / sfx.RATE, 0.4)

    def test_room_extends_a_shot_with_a_tail(self):
        x = np.random.default_rng(1).uniform(-1, 1, sfx.n(0.3))  # sound right up to the end, so the reflections spill over it
        y = sfx.room(x, 0.4, 2000, 0.4)
        self.assertEqual(len(y), len(x) + sfx.n(0.4))
        self.assertGreater(np.abs(y[len(x):len(x) + sfx.n(0.05)]).max(), 0.005)  # the reflections run on past the shot's own end
        self.assertEqual(float(np.abs(y[len(x) + sfx.n(0.2):]).max()), 0.0)  # and no further than tail / 8


def length_s(x):
    return len(x) / sfx.RATE


def centroid_hz(x):
    S = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / sfx.RATE)
    return float((f * S).sum() / S.sum())


class EconomySounds(unittest.TestCase):
    """2026-10-25: the income chime, the cargo drone's fly-by, and the Conductor swarm (a Conductor's four drones fire every 0.4 s)."""

    def test_a_swarm_drone_round_is_one_short_dark_zap_not_the_old_bright_four_zap_stutter(self):
        old = sfx.render_weapon('drone_gun', 5)  # what every swarm drone fired before: 0.4 s of thin zaps
        self.assertGreater(length_s(old), 0.3)
        self.assertGreater(centroid_hz(old), 3500)
        for seed in (1, 2, 3):
            x = sfx.render_weapon('swarm_zap', seed)
            self.assertLess(length_s(x), 0.2, seed)
            self.assertLess(centroid_hz(x), 2500, seed)
            self.assertLess(spectrum_share(x, 3000, 24000), 0.1, seed)
            self.assertEqual(onsets(x), 1, seed)  # one round, not a stutter
        c = sfx.render_weapon('conductor_gun', 4)
        self.assertLess(length_s(c), 0.35)
        self.assertEqual(onsets(c, 0.3), 2)  # its own gun: two rounds

    def test_the_swarm_events_are_limited_and_quiet_in_the_pack(self):
        t = sfx.table()
        weapon = {u['name']: u['weapon'] for u in t['units']}
        self.assertEqual((weapon['Swarm Drone'], weapon['Conductor']), ('swarm_zap', 'conductor_gun'))
        for ev in ('SwarmDroneWeapon', 'ConductorWeapon'):
            o = pack.WEAPON_OVERRIDES[ev]
            self.assertLessEqual(o['limit'], 2, ev)
            self.assertLess(o['volume'], pack.sound_event('x', [], 'sound', 80)['volume'], ev)  # quieter than the default weapon level
            self.assertEqual(o['priority'], 'low', ev)

    def test_the_income_chime_is_short_soft_and_dark_with_a_different_note_per_take(self):
        takes = [sfx.cash(np.random.default_rng(k), k) for k in (1, 2, 3)]
        for x in takes:
            self.assertLess(length_s(x), 0.45)
            self.assertLess(spectrum_share(x, 3000, 24000), 0.05)  # nothing that wears: no energy up where the old drone zaps lived
            self.assertTrue(np.all(np.isfinite(x)))
        self.assertGreater(len({round(centroid_hz(x)) for x in takes}), 2)

    def test_the_income_chime_is_the_viewers_own_2d_sound_in_the_pack(self):
        o = pack.SPECIAL_OVERRIDES['CashReceived']
        self.assertEqual(o['type'], ['ui', 'player'])
        self.assertEqual(o['maxRange'], 0)
        self.assertLessEqual(o['limit'], 2)
        self.assertLessEqual(o['volume'], 60)
        self.assertEqual(pack.SPECIAL_OVERRIDES['DropPadDroneFlyby']['limit'], 2)

    def test_the_cargo_flyby_is_a_low_hum_that_fades_and_falls_in_pitch(self):
        x = sfx.cargo_flyby(np.random.default_rng(3), 1)
        self.assertGreater(length_s(x), 1.4)
        self.assertLess(centroid_hz(x), 900)
        head, tail = np.abs(x[: sfx.n(0.4)]).max(), np.abs(x[-sfx.n(0.4):]).max()
        self.assertGreater(head, 4 * tail)  # it goes away

    def test_the_table_lists_both_as_specials_with_real_recipes(self):
        sp = sfx.table()['specials']
        self.assertEqual((sp['CashReceived'], sp['DropPadDroneFlyby']), ('cash', 'cargo_flyby'))
        self.assertEqual(sp['Weapon_LumenBeam'], 'ground_beam')
        for recipe in sp.values():
            self.assertIn(recipe, sfx.SPECIALS)

    def test_the_lumen_ground_beam_is_a_short_take_unlike_the_designator(self):
        for take in (1, 2, 3):
            x = sfx.SPECIALS['ground_beam'](np.random.default_rng(take), take)
            self.assertLess(len(x) / sfx.RATE, 0.5)  # it fires every 0.4 s
            self.assertGreater(np.abs(x).max(), 0.05)
        d = sfx.SPECIALS['designator'](np.random.default_rng(1), 1)
        self.assertGreater(len(d) / sfx.RATE, 0.9)

    def test_scenery_props_and_the_delivery_drone_keep_the_slots_of_every_other_hit_and_select(self):
        names = {n for n, _, _ in sfx.hit_targets()}
        self.assertFalse({n for n in names if n.startswith('prop.')}, 'a prop got its own hit sound')
        self.assertNotIn('DropPadDrone', names)  # falls back to HitAircraft
        self.assertIn('Comet', names)
        self.assertFalse({n for n, _, _ in sfx.structures() if n.startswith('prop.')})


def vowelish(f0=210.0, seconds=1.2, gaps=((0.5, 0.7),)):
    """A stand-in for speech: a harmonic tone at f0 with a formant-ish shape, silent in the `gaps` (seconds)."""
    t = np.arange(int(seconds * machine.RATE)) / machine.RATE
    x = sum(np.sin(2 * np.pi * k * f0 * t) / (1 + abs(k * f0 - 800) / 300) for k in range(1, 30))
    for a, b in gaps:
        x[int(a * machine.RATE):int(b * machine.RATE)] = 0
    return x / np.abs(x).max()


def frame_env(x, n=480):
    k = len(x) // n
    return np.sqrt((x[:k * n].reshape(k, n) ** 2).mean(axis=1))


class NullDirective(unittest.TestCase):
    """The Null Directive pilot (2026-10-26): its script, the three voice treatments and the audition sounds."""

    REF = os.path.expanduser((os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/threat-command-audio/zh-reference-lines.tsv'))

    def test_the_pilot_script_loads_with_the_exact_ruleset_names_and_its_events(self):
        ls, problems = script.load(null_pilot.SCRIPT)
        self.assertEqual(problems, [])
        events = {l.event for l in ls}
        self.assertEqual(len(ls), 26)
        for e in ('StalkerVoiceSelect', 'RipperVoiceCreate', 'MiteVoiceHack', 'ToteVoiceSelect', 'EvaNull_HackLaunched', 'EvaNull_LowPower'):
            self.assertIn(e, events)

    def test_a_pilot_cast_must_be_designed_and_a_normal_script_still_wants_its_counts(self):
        doc = json.load(open(null_pilot.SCRIPT))
        with tempfile.TemporaryDirectory() as d:
            shutil_copy = lambda n: __import__('shutil').copy(os.path.join(os.path.dirname(null_pilot.SCRIPT), n), d)  # noqa: E731
            shutil_copy('designs.json')
            doc['units'][0]['cast'] = ['null_nobody']
            bad = os.path.join(d, 'null.json')
            json.dump(doc, open(bad, 'w'))
            self.assertTrue(any('null_nobody' in p for p in script.load(bad)[1]))
            doc['pilot'] = False  # without the flag the 2-line units break the 4 / 4 / 4 / 1 rule
            doc['units'][0]['cast'] = ['null_unit']
            json.dump(doc, open(bad, 'w'))
            self.assertTrue(any('wants' in p for p in script.load(bad)[1]))

    def test_no_pilot_line_repeats_another_factions_or_clashes_with_zero_hour(self):
        d = os.path.dirname(null_pilot.SCRIPT)
        paths = [os.path.join(d, f'{f}.json') for f in ('argent', 'kiln', 'fray', 'null')]
        ref = lines.load_reference(self.REF) if os.path.exists(self.REF) else []
        _, problems = script.check(paths, lines.Checker(ref))
        self.assertEqual(problems, [])

    def test_the_vocoder_speaks_on_its_own_note_not_the_speakers(self):
        y = machine.vocode(vowelish(210.0))
        ac = np.correlate(y[8000:12000], y[8000:12000], 'full')[3999:]
        lo, hi = int(machine.RATE / 160), int(machine.RATE / 60)
        f = machine.RATE / (lo + int(np.argmax(ac[lo:hi])))
        self.assertAlmostEqual(f, 82.0, delta=6)  # 82 Hz, not the 210 Hz it was given
        self.assertFalse(np.isnan(y).any())

    def test_the_vocoder_follows_the_words_loudness_and_goes_quiet_in_a_gap(self):
        x = vowelish(150.0, gaps=((0.4, 0.6), (0.9, 1.0)))
        y = machine.vocode(x)
        a, b = frame_env(x), frame_env(y)
        self.assertGreater(np.corrcoef(a, b)[0, 1], 0.85)
        gap = slice(int(0.45 * machine.RATE), int(0.55 * machine.RATE))
        self.assertLess(np.abs(y[gap]).max(), 0.05 * np.abs(y).max())

    def test_the_vocoder_carries_the_formants_of_the_speech(self):
        low = machine.vocode(vowelish(150.0))
        x2 = vowelish(150.0)
        t = np.arange(len(x2)) / machine.RATE
        bright = sum(np.sin(2 * np.pi * k * 150 * t) for k in range(1, 60) if 2800 < k * 150 < 3600)
        y2 = machine.vocode(bright / np.abs(bright).max())
        self.assertGreater(centroid_hz(y2), 1.5 * centroid_hz(low))  # a bright input gives a bright output: the envelope is imposed, not ignored

    def test_ring_mod_puts_sidebands_either_side_and_mix_zero_is_the_dry_voice(self):
        t = np.arange(machine.RATE) / machine.RATE
        x = np.sin(2 * np.pi * 1000 * t)
        y = machine.ring_mod(x, 58.0, 1.0)
        spec = np.abs(np.fft.rfft(y))
        top = np.argsort(spec)[-2:]
        self.assertEqual(sorted(top.tolist()), [942, 1058])
        self.assertTrue(np.allclose(machine.ring_mod(x, 58.0, 0.0), x))

    def test_bit_crush_holds_samples_and_keeps_few_levels(self):
        x = np.sin(2 * np.pi * 220 * np.arange(4800) / machine.RATE)
        y = machine.bit_crush(x, bits=4, hold=4)
        self.assertLessEqual(len(np.unique(y)), 2 ** 4 + 1)
        self.assertTrue(np.all(y[1:4] == y[0]))  # held across the group

    def test_the_formant_shift_lowers_the_voice_and_keeps_its_length(self):
        x = vowelish(150.0)
        y = machine.formant_shift(x, 0.84)
        self.assertLess(centroid_hz(y), 0.97 * centroid_hz(x))
        self.assertAlmostEqual(len(y) / len(x), 1.0, delta=0.03)

    def test_the_three_treatments_are_clearly_different_voices(self):
        with tempfile.TemporaryDirectory() as d:
            raw = os.path.join(d, 'raw.wav')
            synth.write_wav(raw, vowelish(120.0, seconds=1.0, gaps=()), peak_db=-3)
            outs = {t: os.path.join(d, f'{t}.wav') for t in 'ABC'}
            null_pilot.treat(raw, outs)
            ys = {t: machine.load(p) for t, p in outs.items()}
        rms = [20 * np.log10(float(np.sqrt(np.mean(ys[t] ** 2)))) for t in 'ABC']
        self.assertLess(max(rms) - min(rms), 6.0)  # one volume to compare at
        n = min(len(v) for v in ys.values())
        for a, b in (('A', 'B'), ('A', 'C'), ('B', 'C')):
            self.assertLess(abs(np.corrcoef(ys[a][:n], ys[b][:n])[0, 1]), 0.5)  # not the same waveform with a tweak
        cs = sorted(null_pilot.spectral_centroid(ys[t]) for t in 'ABC')
        self.assertGreater(cs[1], 1.1 * cs[0])  # three different spectra, not one with two small variations
        self.assertGreater(cs[2], 1.1 * cs[1])

    def test_a_flat_part_keeps_the_least_expressive_design_and_its_instruction_is_used_verbatim(self):
        with tempfile.TemporaryDirectory() as d:
            flat, lively = os.path.join(d, 'f.wav'), os.path.join(d, 'l.wav')
            tone(flat, 0.8, freq=120)
            Expressive.sweep(self, lively, 100, 150, amp_lo=0.1, amp_hi=0.8)
            self.assertEqual(local.pick_candidate([lively, flat], 'null_unit'), flat)
            self.assertEqual(local.pick_candidate([lively, flat], 'argent_soldier'), lively)  # the others still want the lively one
        self.assertEqual(local.design_instruction('null_unit'), local.designs()['null_unit']['instruction'])
        self.assertNotIn('animated', local.design_instruction('null_unit'))

    def test_the_library_files_the_pilot_voices_by_unit_and_event(self):
        self.assertIn('tc-null-voices', [x['id'] for x in library.SOURCES])
        v = library.null_voice('B', 'StalkerVoiceSelect_1')
        self.assertEqual((v['fixed'], v['voice']['text'], v['voice']['treatment']), (('voice-unit', 'select'), 'Stalker online.', 'B'))
        self.assertEqual(library.null_voice('A', 'MiteVoiceHack_1')['fixed'], ('voice-unit', 'attack'))
        self.assertEqual(library.null_voice('C', 'EvaNull_HackLaunched_1')['voice']['line'], 'HackLaunched')
        self.assertIsNone(library.null_voice('A', 'nonsense'))

    def test_every_audition_sound_renders_finite_and_bounded(self):
        for name, (fn, takes, seed) in null_pilot.SOUNDS.items():
            if name == 'PacketRocket' and not os.path.isdir(sfx.LIB):
                continue
            for take in range(1, takes + 1):
                x = fn(seed + take, take)
                self.assertTrue(np.isfinite(x).all(), name)
                self.assertGreater(np.abs(x).max(), 0.05, name)
                self.assertLess(length_s(x), 3.3, name)
        self.assertEqual(len(null_pilot.SOUNDS), 11)

    def test_the_build_loop_wraps_without_a_click(self):
        x = null_pilot.assembler_loop(3401, 1)
        self.assertAlmostEqual(length_s(x), 2.4, places=2)
        ramp = null_pilot.loopify(np.arange(sfx.n(2.58), dtype=float), 2.4, 0.18)  # a ramp: the end must run straight on into the start
        self.assertLessEqual(abs(ramp[0] - ramp[-1]), 2.0)
        self.assertTrue(np.allclose(null_pilot.loopify(np.ones(sfx.n(2.58)), 2.4, 0.18), 1.0))  # and a steady sound stays steady through the seam

    def test_the_mite_step_is_many_thin_bright_ticks(self):
        x = null_pilot.mite_step(3501, 1)
        self.assertGreater(null_pilot.high_share(x), 0.6)
        env = np.abs(x) > 0.2 * np.abs(x).max()
        onsets = int(np.sum(env[1:] & ~env[:-1]))
        self.assertGreater(onsets, 8)

    def test_the_packet_reloads_on_take_two(self):
        if not os.path.isdir(sfx.LIB):
            self.skipTest('no sound library')
        one, two = null_pilot.packet_rocket(3201, 1), null_pilot.packet_rocket(3202, 2)
        self.assertGreater(length_s(two), length_s(one) + 0.8)
        tail = two[sfx.n(length_s(one) + 0.4):]
        self.assertGreater(np.abs(tail).max(), 0.08 * np.abs(two).max())  # the reload clacks are audible after the motor

    def test_the_hack_warning_is_a_two_tone_alarm_and_the_launch_rises(self):
        w = null_pilot.hack_incoming(3901, 1)
        spec = np.abs(np.fft.rfft(w[: sfx.n(0.18)]))
        f = np.fft.rfftfreq(sfx.n(0.18), 1 / sfx.RATE)
        self.assertAlmostEqual(f[np.argmax(spec)], 740, delta=40)
        second = np.abs(np.fft.rfft(w[sfx.n(0.21):sfx.n(0.36)]))
        f2 = np.fft.rfftfreq(sfx.n(0.36) - sfx.n(0.21), 1 / sfx.RATE)
        self.assertAlmostEqual(f2[np.argmax(second)], 555, delta=40)  # and answers on the lower tone
        l = null_pilot.hack_launch(3801, 1)
        a, b = l[: sfx.n(0.15)], l[sfx.n(0.35):sfx.n(0.5)]  # the blips climb
        self.assertGreater(centroid_hz(b), 1.2 * centroid_hz(a))

    def test_merging_the_pilot_into_the_catalogue_replaces_only_its_own_sources(self):
        def item(i, src):
            return dict(id=i, source=src, ai=dict(labels=[]))
        cat = dict(format='x', sources=[dict(id='kenney')], items=[item('k1', 'kenney'), item('old', 'tc-null-sfx')])
        scratch = dict(sources=[dict(id='tc-null-sfx'), dict(id='tc-null-voices')], items=[item('n1', 'tc-null-sfx'), item('v1', 'tc-null-voices'), item('x', 'kenney')])
        out = null_pilot.merge_catalog(scratch, cat)
        self.assertEqual([i['id'] for i in out['items']], ['k1', 'n1', 'v1'])  # the old pilot item is gone, the scratch's other source is not taken
        self.assertEqual([x['id'] for x in out['sources']], ['kenney', 'tc-null-sfx', 'tc-null-voices'])
        self.assertEqual(null_pilot.merge_catalog(scratch, out), out)  # merging twice changes nothing

    def test_review_groups_put_a_b_c_of_each_line_together_and_keep_other_groups(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'voices'))
            os.makedirs(os.path.join(d, 'sfx'))
            m = dict(event='StalkerVoiceSelect', take=1, text='Stalker online.', scores={'A': 1.0, 'B': 0.9, 'C': 1.0},
                     measure={t: dict(pitchHz=110.0, centroidHz=1500, seconds=1.0) for t in 'ABC'})
            with open(os.path.join(d, 'voices', 'manifest.json'), 'w') as f:
                json.dump([m, dict(m, event='RipperVoiceMove', text='Pursuing.')], f)
            with open(os.path.join(d, 'sfx', 'manifest.json'), 'w') as f:
                json.dump([dict(name='HackLaunch', take=1, centroidHz=1400, above3kPct=10.9)], f)
            ids = [library.slug(f'tc-null-voices/{t}/{e}_1') for e in ('StalkerVoiceSelect', 'RipperVoiceMove') for t in 'ABC'] + [library.slug('tc-null-sfx/HackLaunch_1')]
            cat = dict(items=[dict(id=i, ai=dict(labels=[dict(label='a data burst')])) for i in ids])
            groups = null_pilot.review_groups(d, cat, '2026-10-26T12:00:00Z')
        v = next(g for g in groups if g['id'] == 'null-voice-abc')
        self.assertEqual([i['id'] for i in v['items']], ids[:6])  # A B C of one line, then A B C of the next
        self.assertIn('B (machine)', v['items'][1]['note'])
        self.assertIn('whisper 90%', v['items'][1]['note'])
        self.assertIn('A, B or C', v['note'])
        snd = next(g for g in groups if g['id'] == 'null-sounds')
        self.assertIn('10.9% of energy above 3 kHz', snd['items'][0]['note'])
        self.assertIn('CLAP top label', snd['items'][0]['note'])
        doc = null_pilot.write_requests(groups, dict(format='f', groups=[dict(id='rockets-v2', items=[]), dict(id='null-sounds', items=[])]), '2026-10-26')
        self.assertEqual([g['id'] for g in doc['groups']], ['rockets-v2', 'null-voice-abc', 'null-sounds'])
        self.assertEqual(len(doc['groups'][2]['items']), 1)  # the old copy of the group was replaced, not duplicated

    def test_whisper_hearing_the_homophone_of_mite_still_counts_for_the_script(self):
        self.assertEqual(null_pilot.hear_as_script('Might. Signal clear.', 'Mite. Signal clear.'), 'mite. Signal clear.')
        self.assertEqual(null_pilot.hear_as_script('It might rain.', 'Signal clear.'), 'It might rain.')


def spark_onsets(x, lo=2500, hi=12000, frac=0.25):
    """How many short transients the high band holds: sparks. (Their share of the spectrum is tiny next to a collapse's plates; their count is not.)"""
    hp = sfx.band(x, lo=lo, hi=hi)
    hop = sfx.RATE // 400
    env = np.array([np.abs(hp[i:i + hop]).max() for i in range(0, len(hp) - hop, hop)])
    return int(((env[1:] > frac * env.max()) & (env[:-1] <= frac * env.max())).sum())


def tooth_chop(x):
    """The 1.5 to 8 kHz envelope's modulation energy at 40 to 60 Hz (a saw's teeth, 46 and 52 Hz) against 100 to 200 Hz."""
    hp = np.abs(sfx.band(x, lo=1500, hi=8000))
    hop = sfx.RATE // 1000
    env = np.array([hp[i:i + hop].mean() for i in range(0, len(hp) - hop, hop)])[:600]
    env = env - env.mean()
    S = np.abs(np.fft.rfft(env * np.hanning(len(env)))) ** 2
    f = np.fft.rfftfreq(len(env), 1 / 1000)
    return float(S[(f >= 40) & (f <= 60)].sum() / (S[(f >= 100) & (f <= 200)].sum() + 1e-12))


class NullDirectiveCombat(unittest.TestCase):
    """Null Directive's combat and structure sounds (2026-10-26): weapons, hits, deaths, structure selects and the ambience audition loops."""

    ND = 'u2050.FactionNullDirective'

    def objects(self):
        return [e for e in json.load(open(sfx.RULES))['entries'] if e.get('faction') == self.ND]

    def library(self):
        return os.path.exists(os.path.join(sfx.LIB, sfx.SIGNATURE['NullDirective'][0]))

    def test_every_armed_machine_has_a_machine_recipe_and_an_unarmed_one_has_none(self):
        table = {u['name']: u for u in sfx.table()['units']}
        armed = {e['id'].split('.', 1)[1] for e in self.objects() if e['weaponSets']}
        self.assertEqual(armed, {'Stalker', 'Ripper', 'Packet', 'Sentinel', 'Spindle', 'Phalanx', 'Auger', 'Mandate', 'Writ', 'Veto'})  # a new armed machine in the ruleset must get a recipe: this list is the reminder
        for name in armed:
            self.assertIn(table[name]['weapon'], ('null_rifle', 'null_saw', 'null_rocket', 'null_turret', 'null_sniper', 'null_hammer', 'null_drill', 'null_mandate', 'howitzer', 'null_veto'), name)
            self.assertIn(table[name]['weapon'], sfx.WEAPONS)
        for e in self.objects():
            name = e['id'].split('.', 1)[1]
            if e['category'] == 'unit' and not e['weaponSets']:
                self.assertIsNone(table[name]['weapon'], name)
        self.assertEqual(len({table[n]['weapon'] for n in armed}), 10)  # one recipe each: no two machines share a gun

    def test_every_machine_unit_dies_into_a_machine_pool_small_ones_light_and_tracked_or_walking_ones_heavy(self):
        table = {u['name']: u for u in sfx.table()['units']}
        units = [e for e in self.objects() if e['category'] == 'unit']
        self.assertEqual(len(units), 13)
        for e in units:
            name = e['id'].split('.', 1)[1]
            self.assertEqual(table[name]['die'], 'machine' if 'infantry' in e['kinds'] else 'machineHeavy', name)
        self.assertEqual(sfx.DIE_KINDS[:9], ('light', 'heavy', 'air', 'drone', 'building', 'impactLight', 'impactHeavy', 'blast', 'impactEnergy'))  # a pool's seed is its index
        self.assertEqual(sfx.DIE_KINDS[9:], ('machine', 'machineHeavy'))

    def test_machine_hit_classes(self):
        cls = {n: c for n, c, _ in sfx.hit_targets()}
        for n in ('Mite', 'Stalker', 'Ripper', 'Packet', 'Spindle', 'Phalanx', 'Auger'):
            self.assertEqual(cls[n], 'robot', n)  # a soldier-sized robot is a metal body, not flesh
        self.assertEqual(cls['Warden'], 'infantry')
        for n in ('Core', 'Reactor', 'Fabricator', 'Intake', 'Sentinel', 'Blackout'):
            self.assertEqual(cls[n], 'machinery', n)
        self.assertEqual(cls['CommandHub'], 'structure')
        self.assertIn(cls['Assembler'], ('vehicle', 'armour'))  # tracked or wheeled machines already hit as metal plates

    def test_robot_hits_use_plates_and_no_flesh(self):
        for cls in ('robot', 'machinery'):
            for rel in sfx.HIT_MATERIAL[cls]:
                self.assertNotRegex(rel, r'Punch|Soft|Wood|Bell|Metal_', cls)  # no flesh, wood, bell ring or clang (solar.io's no-anvil rule)

    def test_the_machine_faction_goes_last_in_every_hit_class_so_no_older_object_changes_recording(self):
        def obj(name, kinds, faction):
            return dict(id=f'u2050.{name}', kinds=kinds, faction=faction, geometry=dict(majorRadius=10), armorSets=[dict(armor='u2050.Armor_Structure')], locomotorSets=[])
        # a ruleset with machines first and in the middle: the older objects keep their relative order and the machines come after the fallbacks
        entries = [obj('Mite', ['infantry'], self.ND), obj('Alpha', ['infantry'], 'u2050.FactionArgent'), obj('Core', ['structure'], self.ND),
                   obj('Beta', ['structure'], 'u2050.FactionArgent'), obj('Gamma', ['infantry'], 'u2050.FactionKiln')]
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'objects.json')
            json.dump(dict(entries=entries), open(path, 'w'))
            events = [e for e, _, _ in sfx.ordered_hits(path)]
        self.assertEqual(events, ['AlphaHit', 'BetaHit', 'GammaHit', 'HitInfantry', 'HitVehicle', 'HitAircraft', 'HitStructure', 'MiteHit', 'CoreHit'])

    def test_the_real_ruleset_orders_the_machines_after_every_older_hit_and_every_fallback(self):
        events = [e for e, _, _ in sfx.ordered_hits()]
        machines = {f'{n}Hit' for n in sfx.machine_stems()}
        self.assertEqual(len(machines), 20)
        first = min(events.index(m) for m in machines)
        self.assertGreater(first, events.index('HitStructure'))
        self.assertEqual(set(events[first:]), machines)

    def test_machine_structures_get_their_own_faction_signature_and_roles(self):
        st = {n: (f, r) for n, f, r in sfx.structures()}
        self.assertEqual(st['Reactor'], ('NullDirective', 'power'))
        self.assertEqual(st['Fabricator'], ('NullDirective', 'factory'))
        self.assertEqual(st['Intake'], ('NullDirective', 'factory'))
        self.assertEqual(st['Sentinel'], ('NullDirective', 'defense'))
        self.assertEqual(st['Core'], ('NullDirective', 'comms'))
        self.assertEqual(st['Blackout'], ('NullDirective', 'power'))  # a capacitor mast hums like the Reactor
        self.assertEqual(st['CommandHub'][0], 'Argent')  # an older faction's roles and signature are not touched
        self.assertEqual([n for n, (f, _) in st.items() if f == 'NullDirective' and n not in sfx.machine_stems()], [])

    def test_the_reactor_select_hums(self):
        if not self.library():
            self.skipTest('no sound library')
        hum = lambda role, slot: np.mean([spectrum_share(sfx.select_sound('NullDirective', role, slot, t), 40, 160) for t in (1, 2)])  # noqa: E731
        for slot in (1, 2):  # the mains and its first harmonics: 50, 100 and 150 Hz
            self.assertGreater(hum('power', slot), 0.4, slot)
            for role in ('comms', 'factory', 'defense'):
                self.assertLess(hum(role, slot), 0.05, (role, slot))

    def test_a_machine_dies_in_sparks_and_a_falling_whine_and_a_bigger_one_is_lower_and_longer(self):
        small, big = [sfx.render_die('machine', 7100 + k) for k in range(2)], [sfx.render_die('machineHeavy', 7200 + k) for k in range(2)]
        for x in small + big:
            self.assertTrue(np.all(np.isfinite(x)))
            self.assertGreaterEqual(spark_onsets(x), 11, spark_onsets(x))  # the sparks: a dozen and more ticks (without them: 4 to 9)
        self.assertGreater(min(length_s(x) for x in big), max(length_s(x) for x in small))
        self.assertLess(np.mean([centroid_hz(x) for x in big]), np.mean([centroid_hz(x) for x in small]))

    def test_the_machine_weapons(self):
        if not self.library():
            self.skipTest('no sound library')
        t = {u['name']: u['weapon'] for u in sfx.table()['units']}
        shots = {n: [sfx.render_weapon(t[n], 3000 + 10 * k, slot=0) for k in (1, 2, 3)] for n in ('Stalker', 'Ripper', 'Packet', 'Sentinel')}
        for n, xs in shots.items():
            self.assertEqual(len({round(float(x.sum()), 3) for x in xs}), 3, n)  # three different takes
            for x in xs:
                self.assertTrue(np.all(np.isfinite(x)), n)
        for x in shots['Stalker']:
            self.assertLess(length_s(x), 1.6)
            self.assertGreaterEqual(onsets(x, 0.3), 3)  # a burst
        for x in shots['Ripper']:
            self.assertGreater(spectrum_share(x, 3000, 24000), 0.2)  # a blade and sparks: bright
            self.assertGreater(tooth_chop(x), 5.0, tooth_chop(x))  # and chopped at the teeth (46 and 52 Hz): 5.6 to 8.8; unchopped, 4.2
            self.assertLess(length_s(x), 1.3)
        for x in shots['Packet']:
            self.assertLess(centroid_hz(x), 1000)  # the Interceptor's thruster and wind
            self.assertLess(length_s(x), 2.2)
        for x in shots['Sentinel']:
            self.assertLess(centroid_hz(x), 900)
            self.assertLess(length_s(x), 2.3)

    def test_the_second_round_machine_weapons_and_the_blackout_stings(self):
        if not self.library():
            self.skipTest('no sound library')
        t = {u['name']: u['weapon'] for u in sfx.table()['units']}
        self.assertEqual({n: t[n] for n in ('Spindle', 'Phalanx', 'Auger', 'Mandate')},
                         {'Spindle': 'null_sniper', 'Phalanx': 'null_hammer', 'Auger': 'null_drill', 'Mandate': 'null_mandate'})
        shots = {n: [sfx.render_weapon(t[n], 4000 + 10 * k, slot=0) for k in (1, 2, 3)] for n in ('Spindle', 'Phalanx', 'Auger', 'Mandate')}
        for n, xs in shots.items():
            self.assertEqual(len({round(float(x.sum()), 3) for x in xs}), 3, n)  # three different takes
            for x in xs:
                self.assertTrue(np.all(np.isfinite(x)), n)
                self.assertGreater(float(np.abs(x).max()), 0.1, n)
        for x in shots['Spindle']:
            self.assertLessEqual(onsets(x, 0.3), 2)  # one round (and the charge ahead of it), not a burst
            self.assertLess(length_s(x), 1.9)
        for x in shots['Phalanx']:
            self.assertLess(centroid_hz(x), 600)  # a plate slam and its sub thump
            self.assertLess(length_s(x), 1.3)
        for x in shots['Auger']:
            self.assertLess(length_s(x), 1.5)
            self.assertGreater(spectrum_share(x, 100, 600), 0.2)  # a low grind
        for x in shots['Mandate']:
            self.assertGreaterEqual(onsets(x, 0.3), 4)  # a chain gun burst, then the rocket
            self.assertLess(length_s(x), 3.0)
        # the Blackout's three stings: three different takes each, finite, a second or two long, and the warning is a power-down rather than the hacks' klaxon
        stings = {name: [sfx.SPECIALS[r](np.random.default_rng(900 + k), k) for k in (1, 2, 3)]
                  for name, r in (('launch', 'blackout_launch'), ('incoming', 'blackout_incoming'), ('restored', 'blackout_restored'))}
        for name, xs in stings.items():
            self.assertEqual(len({round(float(x.sum()), 3) for x in xs}), 3, name)
            for x in xs:
                self.assertTrue(np.all(np.isfinite(x)), name)
                self.assertGreater(length_s(x), 1.0, name)
                self.assertLess(length_s(x), 2.5, name)
        for x in stings['incoming']:
            self.assertLess(centroid_hz(x), 900)
        specials = sfx.table()['specials']
        self.assertEqual({e: specials[e] for e in ('BlackoutLaunch', 'BlackoutIncoming', 'BlackoutRestored')},
                         {'BlackoutLaunch': 'blackout_launch', 'BlackoutIncoming': 'blackout_incoming', 'BlackoutRestored': 'blackout_restored'})

    def test_the_steel_ring_is_a_resonance_at_its_period(self):
        imp = np.zeros(sfx.n(0.05))
        imp[0] = 1.0
        d = sfx.n(0.0011)
        y = sfx.ring(imp, 0.0011, feedback=0.5, wet=1.0)
        self.assertAlmostEqual(float(y[d]), 0.5, places=6)       # one echo a period later, at the feedback
        self.assertAlmostEqual(float(y[2 * d]), 0.25, places=6)  # and its echo
        self.assertAlmostEqual(float(y[d // 2]), 0.0, places=6)  # nothing between

    def test_the_ambience_loops_wrap_without_a_click_and_are_the_stated_length(self):
        for name, seconds in sfx.AMBIENT.items():
            x = sfx.ambient_loop(name)
            self.assertEqual(len(x), sfx.n(seconds), name)
            self.assertLess(abs(x[0] - x[-1]), 6 * np.percentile(np.abs(np.diff(x)), 99), name)  # the seam steps no more than the sound does anywhere
            self.assertGreater(float(np.abs(x).max()), 0.001, name)
        wrapped = sfx.loopify(np.arange(sfx.n(1.3), dtype=float), 1.0, 0.25)  # a ramp: the end must run straight on into the start
        self.assertAlmostEqual(float(wrapped[0] - wrapped[-1]), 1.0, delta=0.01)  # the first sample is the one after the last: a ramp, not a jump back to 0

    def test_the_audition_loops_are_not_pack_events(self):
        events = {e['id'] for e in json.load(open(os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')))['events']}
        for name in sfx.AMBIENT:
            self.assertNotIn(name, events)  # the audition files are named by loop (NullCore); the pack's events are named by template (CoreAmbient), see StructureAmbience


class StructureAmbience(unittest.TestCase):
    """The structures' idle hums (2026-10-27): one `<Stem>Ambient` event per structure template, a loop the engine starts with the structure and stops with it."""

    EVENTS = os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')

    def listed(self):
        return sfx.table()['ambience']

    def test_sfx_json_names_each_hum_by_its_template_stem_and_a_known_loop(self):
        rules = {e['id'] for e in json.load(open(sfx.RULES))['entries'] if e['category'] == 'structure'}
        self.assertEqual([a['event'] for a in self.listed()][:6], ['CoreAmbient', 'ReactorAmbient', 'FabricatorAmbient', 'CoreAmbientDamaged', 'ReactorAmbientDamaged', 'FabricatorAmbientDamaged'])
        for a in self.listed():
            plain = a['event'].removesuffix('Damaged')
            self.assertTrue(plain.endswith('Ambient'), a)
            self.assertEqual(a.get('state'), 'damaged' if a['event'].endswith('Damaged') else None, a)
            if a['loop'].startswith('Null'):  # the Null Directive's structures (the step-3 loops name a munition, a field or the Static: StepThreeSounds)
                self.assertIn('u2050.' + plain[:-len('Ambient')], rules, a)  # the engine looks it up by the structure's template stem (the rule `<Stem>Select` follows)
            self.assertIn(a['loop'], sfx.AMBIENT, a)
        self.assertEqual(len({a['event'] for a in self.listed()}), len(self.listed()))

    def test_a_hum_event_is_a_looping_world_sound_heard_only_close_one_voice_lowest_priority(self):
        e = pack.ambient_event('ReactorAmbient', ['audio/sfx/ReactorAmbient_1.ogg'])
        for field, want in [('control', ['loop']), ('limit', 1), ('priority', 'lowest'), ('minRange', 40), ('maxRange', 350), ('volume', 35),
                            ('type', ['world', 'shrouded', 'everyone']), ('loopCount', 0), ('pitchShift', [0, 0]), ('volumeShift', 0), ('files', ['audio/sfx/ReactorAmbient_1.ogg'])]:
            self.assertEqual(e[field], want, field)

    def test_the_committed_pack_has_the_three_hums_as_encoded_loops_of_the_stated_length(self):
        events = {e['id']: e for e in json.load(open(self.EVENTS))['events']}
        seconds = {a['event']: sfx.AMBIENT[a['loop']] for a in self.listed()}
        for name, want in seconds.items():
            e = events[name]
            self.assertEqual(e, pack.ambient_event(name, [f'audio/sfx/{name}_1.ogg'], **pack.LOOP_OVERRIDES.get(name, {})), name)
            path = os.path.join(sfx.ROOT, 'content/packs/u2050-audio', e['files'][0])
            self.assertTrue(os.path.exists(path), path)
            if subprocess.run(['which', 'ffprobe'], capture_output=True).returncode != 0:
                continue
            got = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout)
            self.assertAlmostEqual(got, want, delta=0.05, msg=name)  # Opus keeps the loop's length, so it still wraps where the source did

    def test_the_older_events_are_not_looped(self):
        events = json.load(open(self.EVENTS))['events']
        looped = sorted(e['id'] for e in events if 'loop' in e['control'] and not e['id'].startswith('Music'))
        self.assertEqual(looped, sorted(a['event'] for a in self.listed()))  # every hum and every step-3 loop, and nothing else

    def test_the_sfx_build_writes_each_hum_as_a_one_take_wav_and_lists_it_in_the_manifest(self):
        table = dict(sfx.table(), units=[], specials={}, genericEvents={})
        with tempfile.TemporaryDirectory() as d:
            tpath = os.path.join(d, 'sfx.json')
            json.dump(table, open(tpath, 'w'))
            with mock.patch.object(sfx, 'DIE_KINDS', []), mock.patch.object(sfx, 'structures', lambda: []), mock.patch.object(sfx, 'ordered_hits', lambda: []), mock.patch.object(sfx, 'UI', []):
                sfx.build(os.path.join(d, 'out'), tpath)
            manifest = json.load(open(os.path.join(d, 'out', 'manifest.json')))
            self.assertEqual([(m['event'], m['recipe'], m['takes']) for m in manifest],
                             [(a['event'], f"ambient:{a['loop']}" + (':damaged' if a.get('state') else ''), 1) for a in self.listed()])
            for a in self.listed():
                ch, width, rate, x = read(os.path.join(d, 'out', a['event'], f"{a['event']}_1.wav"))
                self.assertEqual((ch, width), (1, 2))
                self.assertEqual(len(x), sfx.n(sfx.AMBIENT[a['loop']]), a)
                self.assertAlmostEqual(float(np.abs(x).max()), 10 ** (-6 / 20), delta=0.01, msg=a)  # -6 dB peak, no fade-out dip at the seam

    def test_a_damaged_hum_is_the_same_loop_strained_not_a_louder_or_different_one(self):
        # 2026-11-08: sputtering (dropouts), crackle and a driven, sagging hum on top of the base; the base keeps its own take
        for name in (n for n in sfx.AMBIENT if n.startswith('Null')):  # the damaged variant is the Null Directive's structures' only (sfx.json `ambience`)
            base, dmg = sfx.ambient_loop(name), sfx.ambient_loop(name, damaged=True)
            self.assertEqual(len(base), len(dmg), name)
            self.assertFalse(np.allclose(base, dmg), name)
            self.assertEqual(sfx.ambient_loop(name).tolist(), base.tolist(), name)  # deterministic: the base is not touched by the variant
            def windows(x):  # RMS of each 100 ms window
                w = sfx.n(0.1)
                return np.array([np.sqrt(np.mean(x[i:i + w] ** 2)) for i in range(0, len(x) - w, w)])
            # sputter: some 100 ms window drops far under the median one
            self.assertLess(windows(dmg).min(), 0.35 * np.median(windows(dmg)), name)
            # crackle: a larger share of the energy sits in the 3 to 9 kHz band than in the plain hum
            share = lambda x: float(np.sqrt(np.mean(sfx.band(x, lo=3000, hi=9000) ** 2) / np.mean(x ** 2)))
            if name != 'NullFabricator':  # the Fabricator's plain hum already stamps bright clicks every second, so the crackle does not stand out in this measure there
                self.assertGreater(share(dmg), 1.3 * share(base), name)


class StepThreeSounds(unittest.TestCase):
    """Step 3 (2026-11-11, docs/plans/2050-projectiles.md): the flights, the impacts, the fields, point defence and jamming. The engine finds each by a name it is
    given (`realCatalog.ts`, `munitions.ts`); these tests hold the names, the loops and the pack to what the engine looks up."""

    EVENTS = os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')
    FLIGHTS = {'GuidedMissileAmbient': 'guidedMissile', 'UnguidedRocketAmbient': 'unguidedRocket', 'BallisticMissileAmbient': 'ballisticMissile',
               'ArtilleryShellAmbient': 'artilleryShell', 'FlatShellAmbient': 'flatShell'}
    FIELDS = {'FireFieldAmbient': 'fireField', 'HeatZoneAmbient': 'heatZone', 'FireFieldSmallAmbient': 'fireFieldSmall', 'CorrosivePoolAmbient': 'corrosivePool',
              'CorrosivePoolSmallAmbient': 'corrosivePoolSmall', 'FireWallSegmentAmbient': 'fireWallSegment'}
    ONE_SHOTS = {'DetonationMissile': 'detonation_missile', 'DetonationShell': 'detonation_shell', 'DetonationBallistic': 'detonation_ballistic',
                 'Weapon_VigilPointDefense': 'point_defense_vigil', 'Weapon_LumenPointDefense': 'point_defense_lumen', 'MunitionShotDown': 'shot_down',
                 'MunitionJammed': 'jammed'}

    def events(self):
        return {e['id']: e for e in json.load(open(self.EVENTS))['events']}

    def test_every_step_three_event_is_listed_in_the_table_and_made_by_the_build(self):
        table = sfx.table()
        for name, recipe in self.ONE_SHOTS.items():
            self.assertEqual(table['specials'][name], recipe, name)
            self.assertIn(recipe, sfx.SPECIALS, name)
        rows = {a['event']: a['loop'] for a in table['ambience']}
        for name in list(self.FLIGHTS) + list(self.FIELDS) + ['StaticAmbient']:
            self.assertIn(name, rows, name)
            self.assertIn(rows[name], sfx.STEP3_LOOPS, name)
            self.assertIn(rows[name], sfx.AMBIENT, name)

    def test_each_flight_and_field_loop_names_its_munition_or_field_in_the_munitions_archetype(self):
        munitions = json.load(open(os.path.join(sfx.ROOT, 'tools/content/archetypes/munitions.json')))['entries']
        def stem(key):
            return key[0].upper() + key[1:]
        for name, key in {**self.FLIGHTS, **self.FIELDS}.items():
            self.assertIn(key, munitions, name)
            self.assertIn(munitions[key]['role'], ('projectile', 'field'), name)
            self.assertEqual(name, stem(key) + 'Ambient', name)  # the engine finds `<Stem>Ambient` for the helper `u2050.Shot_<Stem>` or `u2050.Field_<Stem>`
        rules = {e['id'] for e in json.load(open(sfx.RULES))['entries']}
        self.assertIn('u2050.Static', rules)  # the Static is a vehicle: its hum is found the same way

    def test_each_step_three_loop_wraps_without_a_click_and_is_the_stated_length(self):
        for name in sfx.STEP3_LOOPS:
            x = sfx.ambient_loop(name)
            self.assertEqual(len(x), sfx.n(sfx.AMBIENT[name]), name)
            self.assertLess(abs(x[0] - x[-1]), 6 * np.percentile(np.abs(np.diff(x)), 99), name)  # the seam steps no more than the sound does anywhere
            self.assertGreater(float(np.abs(x).max()), 0.001, name)

    def test_each_one_shot_renders_a_finite_take_under_three_seconds_with_a_sound_in_it(self):
        for name, recipe in self.ONE_SHOTS.items():
            for take in (1, 2, 3):
                x = sfx.fit(sfx.SPECIALS[recipe](np.random.default_rng(sum(map(ord, name)) * 10 + take), take), 3.0)
                self.assertTrue(np.all(np.isfinite(x)), name)
                self.assertLessEqual(len(x) / sfx.RATE, 3.0, name)
                self.assertGreater(float(np.abs(x).max()), 0.05, name)
                self.assertLess(float(np.abs(x).max()), 10.0, name)  # a take is normalised to -1 dB on write (sfx.build), so only a runaway recipe is caught here

    def test_the_committed_pack_has_each_step_three_event_as_a_sound_with_its_loop_or_its_one_shot_control(self):
        events = self.events()
        for name in list(self.FLIGHTS) + list(self.FIELDS) + ['StaticAmbient']:
            self.assertEqual(events[name]['control'], ['loop'], name)
            self.assertEqual(events[name]['kind'], 'sound', name)
            self.assertEqual(events[name]['files'], [f'audio/sfx/{name}_1.ogg'], name)
        for name in self.ONE_SHOTS:
            self.assertEqual(events[name]['kind'], 'sound', name)
            self.assertNotIn('loop', events[name]['control'], name)
            self.assertEqual(len(events[name]['files']), 3, name)

    def test_a_flight_loop_is_one_per_projectile_within_a_few_voices_and_a_field_loop_is_quieter_and_nearer(self):
        events = self.events()
        for name in self.FLIGHTS:
            self.assertLessEqual(events[name]['limit'], 3, name)
            self.assertGreaterEqual(events[name]['maxRange'], 500, name)
        for name in self.FIELDS:
            self.assertLessEqual(events[name]['limit'], 2, name)
            self.assertLessEqual(events[name]['maxRange'], 450, name)
        self.assertEqual(events['StaticAmbient']['limit'], 1)


class HackSounds(unittest.TestCase):
    """Hacking, Firewall and mode sounds and the announcer's hack lines (2026-10-27): faction-neutral events promoted from the Null Directive pilot, plus per-side lines."""

    EVENTS = os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')
    SOUND_EVENTS = {'HackLaunch': 'hack_launch', 'HackIncoming': 'hack_incoming', 'HackRestored': 'hack_restored', 'Firewall': 'firewall',
                    'ModePickDefensive': 'mode_defensive', 'ModePickAggressive': 'mode_aggressive'}
    LINES = ['HackedPower', 'HackedSupply', 'HackedProduction', 'HackedDefences', 'HackedRadar', 'HackedCash', 'HackIncoming', 'HackLaunched', 'SystemsRestored', 'FirewallOnline']

    @staticmethod
    def dominant(x, lo, hi, a, b):
        """The strongest frequency between lo and hi Hz in x[a s : b s]."""
        w = x[sfx.n(a):sfx.n(b)]
        s = np.abs(np.fft.rfft(w * np.hanning(len(w))))
        f = np.fft.rfftfreq(len(w), 1 / sfx.RATE)
        m = (f >= lo) & (f <= hi)
        return float(f[m][np.argmax(s[m])])

    def render(self, event, take=1):
        return sfx.SPECIALS[self.SOUND_EVENTS[event]](np.random.default_rng(sum(map(ord, event)) * 10 + take), take)

    def test_sfx_json_gives_each_sound_event_a_recipe_that_exists(self):
        specials = sfx.table()['specials']
        for event, recipe in self.SOUND_EVENTS.items():
            self.assertEqual(specials.get(event), recipe, event)
            self.assertIn(recipe, sfx.SPECIALS, event)

    def test_the_warning_is_the_pilots_two_tone_alarm_and_answers_on_the_lower_tone(self):
        w = self.render('HackIncoming')
        self.assertAlmostEqual(self.dominant(w, 300, 1200, 0.0, 0.18), 740, delta=40)
        self.assertAlmostEqual(self.dominant(w, 300, 1200, 0.21, 0.36), 555, delta=40)

    def test_the_launch_rises(self):
        for take in (1, 2, 3):
            l = self.render('HackLaunch', take)
            self.assertGreater(self.dominant(l, 250, 4000, 0.40, 0.50), 1.5 * self.dominant(l, 250, 4000, 0.0, 0.06), take)  # the blips' pitch climbs
            self.assertGreater(centroid_hz(l[sfx.n(0.35):sfx.n(0.5)]), 1.2 * centroid_hz(l[: sfx.n(0.15)]))

    def test_the_restored_chime_is_short_climbs_a_major_triad_and_is_not_a_klaxon(self):
        r = self.render('HackRestored')
        self.assertLess(length_s(r), 1.0)
        first, last = self.dominant(r, 500, 1500, 0.06, 0.12), self.dominant(r, 500, 1500, 0.24, 0.30)
        self.assertGreater(last, 1.3 * first)  # the pings climb
        self.assertLess(self.render('HackRestored')[:sfx.n(0.3)].std(), self.render('HackIncoming')[:sfx.n(0.3)].std())  # and are softer than the alarm

    def test_a_defensive_mode_pick_falls_and_an_aggressive_one_rises(self):
        d, a = self.render('ModePickDefensive'), self.render('ModePickAggressive')
        self.assertLess(self.dominant(d, 100, 400, 0.17, 0.33), self.dominant(d, 100, 400, 0.05, 0.16))
        self.assertGreater(self.dominant(a, 100, 500, 0.17, 0.33), self.dominant(a, 100, 500, 0.05, 0.16))

    def test_each_event_has_takes_that_differ_and_a_render_is_repeatable(self):
        for event in self.SOUND_EVENTS:
            one, two = self.render(event, 1), self.render(event, 2)
            self.assertTrue(len(one) != len(two) or not np.allclose(one, two), f'{event}: takes 1 and 2 are the same')
            self.assertTrue(np.array_equal(one, self.render(event, 1)), f'{event}: not repeatable')
            self.assertGreater(float(np.abs(one).max()), 0.05, event)
            self.assertLessEqual(length_s(one), 3.0, event)

    def test_the_pilot_keeps_its_audition_entry_points_on_the_shared_recipes(self):
        for name, shared in (('hack_launch', lambda s, t: sfx.hack_launch(np.random.default_rng(s), t)), ('hack_incoming', lambda s, t: sfx.hack_incoming(np.random.default_rng(s), t))):
            self.assertTrue(np.array_equal(getattr(null_pilot, name)(3801, 2), shared(3801, 2)), name)
        self.assertGreater(length_s(null_pilot.firewall(4001, 1)), 0.5)
        self.assertFalse(np.array_equal(null_pilot.firewall(4001, 1), null_pilot.firewall(4001, 2)))  # the pilot's take 2 stays the blocked clang
        self.assertFalse(np.array_equal(null_pilot.mode_pick(4101, 1), null_pilot.mode_pick(4101, 2)))

    def test_the_sound_events_reach_the_player_alone_one_at_a_time(self):
        for event in self.SOUND_EVENTS:
            o = pack.SPECIAL_OVERRIDES[event]
            self.assertEqual(o['type'], ['ui', 'player'], event)  # not world, not everyone: the engine raises them for the two players of a hack, or for the local player's own mode
            self.assertEqual((o['limit'], o['minRange'], o['maxRange']), (1, 0, 0), event)
        for event in ('HackIncoming', 'HackLaunch', 'HackRestored', 'Firewall'):
            self.assertEqual(pack.SPECIAL_OVERRIDES[event]['priority'], 'high', event)

    def test_every_faction_script_has_one_line_for_each_hack_event_and_the_pack_builds_exactly_those_events(self):
        for key in self.LINES:
            self.assertEqual(script.EVA_COUNTS[key], 1, key)
            self.assertIn(key, pack.EVA_EVENTS, key)
        for fac in script.FACTIONS:
            doc = json.load(open(os.path.join(pack.SCRIPTS, f'{fac}.json')))
            for key in self.LINES:
                self.assertEqual(len(doc['eva'].get(key, [])), 1, f'{fac} {key}')
            ls, problems = script.load(os.path.join(pack.SCRIPTS, f'{fac}.json'))
            self.assertEqual(problems, [], fac)
            events = {l.event for l in ls}
            for key in self.LINES:
                self.assertIn(f'Eva{script.side_of(fac)}_{key}', events)

    def test_the_hack_lines_do_not_name_the_other_players_mode_or_identity(self):
        for fac in script.FACTIONS:
            doc = json.load(open(os.path.join(pack.SCRIPTS, f'{fac}.json')))
            for key in self.LINES:
                text = ' '.join(doc['eva'][key]).lower()
                for word in ('defensive', 'aggressive', 'mode'):
                    self.assertNotIn(word, text, f'{fac} {key}')

    def test_the_committed_pack_has_the_sounds_and_every_sides_lines(self):
        doc = json.load(open(self.EVENTS))
        ids = {e['id']: e for e in doc['events']}
        for event in self.SOUND_EVENTS:
            self.assertIn(event, ids)
            self.assertEqual(ids[event]['type'], ['ui', 'player'], event)
        for key in self.LINES:
            for side in ('Argent', 'Kiln', 'Fray', 'NullDirective'):
                self.assertIn(f'Eva{side}_{key}', ids, f'{side} {key}')
                self.assertEqual(ids[f'Eva{side}_{key}']['kind'], 'dialog')
            entry = next(e for e in doc['eva'] if e['id'] == key)
            self.assertEqual(sorted(s['side'] for s in entry['sideSounds']), ['Argent', 'Fray', 'Kiln', 'NullDirective'], key)


class NomadJetPackSounds(unittest.TestCase):
    """Ability_NomadJetPackLaunch / _Land (2026-11-08): distinct from the rocket and jet weapons, and named in the table."""

    def test_the_table_names_both_events_with_real_recipes(self):
        sp = sfx.table()['specials']
        self.assertEqual((sp['Ability_NomadJetPackLaunch'], sp['Ability_NomadJetPackLand']), ('jetpack_launch', 'jetpack_land'))
        self.assertIn('jetpack_launch', sfx.SPECIALS)
        self.assertIn('jetpack_land', sfx.SPECIALS)

    def test_launch_is_a_lift_off_burst_and_land_ends_on_a_ground_thump(self):
        for take in (1, 2, 3):
            launch = sfx.SPECIALS['jetpack_launch'](np.random.default_rng(take), take)
            land = sfx.SPECIALS['jetpack_land'](np.random.default_rng(take), take)
            self.assertTrue(1.5 < length_s(launch) < 2.3 and 1.5 < length_s(land) < 2.3)
            # the launch roar thins away; the landing's loudest moment is the touchdown, 1.2 s in, not the start
            self.assertGreater(np.abs(launch[sfx.n(0.3): sfx.n(1.2)]).max(), 4 * np.abs(launch[-sfx.n(0.2):]).max())
            self.assertGreater(np.abs(land[sfx.n(1.15): sfx.n(1.4)]).max(), np.abs(land[: sfx.n(0.6)]).max())

    def test_they_sit_lower_than_the_rocket_weapons(self):
        rocket = sfx.WEAPONS['rocket'](np.random.default_rng(1))
        for recipe in ('jetpack_launch', 'jetpack_land'):
            x = sfx.SPECIALS[recipe](np.random.default_rng(1), 1)
            self.assertLess(centroid_hz(x), 0.7 * centroid_hz(rocket))


class HitSlots(unittest.TestCase):
    """The recording slots of the hits and structure selects are a committed table (docs/skins/2050/sfx-slots.json), so an object added to the ruleset moves no other
    object's sound (2026-10-27: Cipher and Wire re-slotted 69 hits)."""

    def committed(self):
        return sfx.load_slots(sfx.SLOTS)

    def wanted_hits(self, path=None):
        return [(cls, ev) for ev, cls, _ in (sfx.ordered_hits(path) if path else sfx.ordered_hits())]

    def ruleset_with(self, d, extra, at):
        """The real ruleset with `extra` objects inserted at index `at` (0 = first, -1 = last)."""
        entries = json.load(open(sfx.RULES))['entries']
        entries = entries[:at] + extra + entries[at:] if at >= 0 else entries + extra
        path = os.path.join(d, 'objects.json')
        json.dump(dict(entries=entries), open(path, 'w'))
        return path

    @staticmethod
    def obj(name, kinds, faction='u2050.FactionArgent'):
        return dict(id=f'u2050.{name}', kinds=kinds, faction=faction, category='structure' if 'structure' in kinds else 'unit', geometry=dict(majorRadius=10),
                    armorSets=[dict(armor='u2050.Armor_Structure')], locomotorSets=[])

    def test_an_object_added_anywhere_in_the_ruleset_changes_no_existing_slot(self):
        for at in (0, 40, 120, -1):
            with tempfile.TemporaryDirectory() as d:
                # one new soldier, one new tank-less vehicle and two new buildings of an existing faction, whatever their place in the file
                extra = [self.obj('ZedSoldier', ['infantry']), self.obj('AaaTrooper', ['infantry']), self.obj('ZedHall', ['structure']), self.obj('AaaHall', ['structure'])]
                path = self.ruleset_with(d, extra, at)
                slots = copy.deepcopy(self.committed())
                before = copy.deepcopy(slots)
                hit = sfx.allocate_slots(slots, 'hit', self.wanted_hits(path))
                sel = sfx.allocate_slots(slots, 'select', [(f, n) for n, f, _ in sfx.structures(path)])
            for kind, got in (('hit', hit), ('select', sel)):
                old = {(g, k): v for g, grp in before[kind].items() for k, v in grp.items()}
                self.assertGreater(len(old), {'hit': 140, 'select': 40}[kind], kind)  # the committed table is not empty (a vacuous comparison would pass; 2026-11-11: 50 selects, after the ruleset's six were retired)
                for key, slot in old.items():
                    self.assertEqual(got[key], slot, (at, kind, key))
            news = {k: v for k, v in hit.items() if k[1] in ('ZedSoldierHit', 'AaaTrooperHit', 'ZedHallHit', 'AaaHallHit')}
            self.assertEqual(len(news), 4)
            ever = {(g, k): v for g, grp in before['hit'].items() for k, v in grp.items()}
            for (cls, ev), slot in news.items():
                self.assertGreater(slot, max(v for (g, _), v in ever.items() if g == cls), (at, ev))  # a new object takes a new slot, past every old one
            self.assertEqual(len({v for (c, _), v in hit.items() if c == 'infantry'}), len([1 for (c, _) in hit if c == 'infantry']))  # slots of a class are distinct

    def test_the_committed_table_is_current_with_the_ruleset(self):
        slots = copy.deepcopy(self.committed())
        before = copy.deepcopy(slots)
        sfx.allocate_slots(slots, 'hit', self.wanted_hits())
        sfx.allocate_slots(slots, 'select', [(f, n) for n, f, _ in sfx.structures()])
        self.assertEqual(slots, before, 'run tools/audio/sfx.py and commit docs/skins/2050/sfx-slots.json: an object has no slot, or one left the ruleset')

    def test_the_slots_the_pack_was_built_with_are_pinned(self):
        # typed by hand from the table as seeded from the pack committed on 2026-10-27 (a swap or a renumbering of any of these re-records a hit or a select in the pack)
        slots = self.committed()
        for cls, ev, want in [('infantry', 'RabbleHit', 11), ('infantry', 'SplicerHit', 14), ('infantry', 'TinkerHit', 16), ('infantry', 'VesperHit', 18), ('infantry', 'WardenHit', 19),
                              ('infantry', 'WraithHit', 20), ('infantry', 'HitInfantry', 21), ('structure', 'CacheHit', 12), ('structure', 'FlakNestHit', 28),
                              ('vehicle', 'ArkHit', 0), ('machinery', 'CoreHit', 0)]:
            self.assertEqual(slots['hit'][cls][ev], want, ev)
        for fac, name, want in [('Fray', 'Cache', 2), ('Fray', 'Warren', 18), ('Argent', 'SupplyDock', 14), ('NullDirective', 'Core', 0), ('NullDirective', 'Reactor', 3)]:
            self.assertEqual(slots['select'][fac][name], want, name)

    def test_cipher_and_wire_took_the_next_free_infantry_slots_and_the_old_ones_kept_theirs(self):
        infantry = self.committed()['hit']['infantry']
        self.assertEqual(infantry['HitInfantry'], 21)  # the class fallback keeps the slot it had before the two were added
        self.assertEqual((infantry['CipherHit'], infantry['WireHit']), (22, 23))
        retired = self.committed()['retired']['hit'].get('infantry', {}).values()  # a removed infantry object keeps its slot, never reused (2026-11-11 drift: slot 13)
        self.assertEqual(sorted(list(infantry.values()) + list(retired)), list(range(24)))

    def test_a_removed_object_retires_its_slot_which_is_never_reused_and_returns_with_it(self):
        slots = sfx.load_slots(None)
        a = sfx.allocate_slots(slots, 'hit', [('infantry', 'AHit'), ('infantry', 'BHit'), ('infantry', 'CHit')])
        self.assertEqual([a[('infantry', e)] for e in ('AHit', 'BHit', 'CHit')], [0, 1, 2])
        b = sfx.allocate_slots(slots, 'hit', [('infantry', 'AHit'), ('infantry', 'CHit')])  # B leaves the ruleset
        self.assertEqual(b, {('infantry', 'AHit'): 0, ('infantry', 'CHit'): 2})
        self.assertEqual(slots['retired']['hit'], {'infantry': {'BHit': 1}})
        c = sfx.allocate_slots(slots, 'hit', [('infantry', 'DHit'), ('infantry', 'AHit'), ('infantry', 'CHit')])  # D arrives before A and C
        self.assertEqual((c[('infantry', 'DHit')], c[('infantry', 'AHit')], c[('infantry', 'CHit')]), (3, 0, 2))  # not 1: B's slot is not handed out
        d = sfx.allocate_slots(slots, 'hit', [('infantry', 'BHit'), ('infantry', 'AHit'), ('infantry', 'CHit'), ('infantry', 'DHit')])  # B returns, D stays
        self.assertEqual(d[('infantry', 'BHit')], 1)
        self.assertEqual(slots['retired']['hit'], {})
        e = sfx.allocate_slots(slots, 'hit', [('infantry', 'AHit')])  # everything but A leaves, the newest was the last slot
        f = sfx.allocate_slots(slots, 'hit', [('infantry', 'AHit'), ('infantry', 'EHit')])
        self.assertEqual((e[('infantry', 'AHit')], f[('infantry', 'EHit')]), (0, 4))  # past the retired D (3), not back at 1

    def test_an_object_that_changes_class_takes_a_new_slot_in_the_new_class_and_retires_the_old(self):
        slots = sfx.load_slots(None)
        sfx.allocate_slots(slots, 'hit', [('vehicle', 'XHit'), ('vehicle', 'YHit')])
        got = sfx.allocate_slots(slots, 'hit', [('armour', 'XHit'), ('vehicle', 'YHit')])
        self.assertEqual((got[('armour', 'XHit')], got[('vehicle', 'YHit')]), (0, 1))
        self.assertEqual(slots['retired']['hit'], {'vehicle': {'XHit': 0}})

    def test_selects_count_slots_per_faction_with_the_same_rules(self):
        slots = sfx.load_slots(None)
        sfx.allocate_slots(slots, 'select', [('Argent', 'Hub'), ('Fray', 'Cache')])
        got = sfx.allocate_slots(slots, 'select', [('Fray', 'New'), ('Argent', 'Hub'), ('Argent', 'Hall'), ('Fray', 'Cache')])
        self.assertEqual(got, {('Fray', 'New'): 1, ('Argent', 'Hub'): 0, ('Argent', 'Hall'): 1, ('Fray', 'Cache'): 0})

    def test_save_is_stable_and_only_rewrites_on_change(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'slots.json')
            slots = sfx.load_slots(None)
            sfx.allocate_slots(slots, 'hit', [('infantry', 'AHit')])
            self.assertTrue(sfx.save_slots(slots, path))
            self.assertFalse(sfx.save_slots(sfx.load_slots(path), path))
            self.assertEqual(json.load(open(path))['hit'], {'infantry': {'AHit': 0}})
            self.assertTrue(open(path).read().startswith('{\n "about"'))  # indent=1, like sfx.json

    def test_the_build_renders_each_hit_and_select_from_its_table_slot_not_its_place_in_the_ruleset(self):
        if not os.path.exists(os.path.join(sfx.LIB, sfx.SIGNATURE['Fray'][0])):
            self.skipTest('no sound library')
        table = dict(sfx.table(), units=[], specials={}, genericEvents={}, ambience=[])
        slots = sfx.load_slots(None)
        slots['hit'] = {'infantry': {'WardenHit': 11, 'ZedHit': 4}}
        slots['select'] = {'Fray': {'Cache': 6}}
        with tempfile.TemporaryDirectory() as d:
            tpath, spath = os.path.join(d, 'sfx.json'), os.path.join(d, 'slots.json')
            json.dump(table, open(tpath, 'w'))
            json.dump(slots, open(spath, 'w'))
            with mock.patch.object(sfx, 'DIE_KINDS', []), mock.patch.object(sfx, 'UI', []), \
                    mock.patch.object(sfx, 'structures', lambda: [('Cache', 'Fray', 'comms')]), \
                    mock.patch.object(sfx, 'ordered_hits', lambda: [('ZedHit', 'infantry', 9.0), ('WardenHit', 'infantry', 10.0)]):  # Zed first: its place would be slot 0
                sfx.build(os.path.join(d, 'out'), tpath, spath)
            for ev, want in (('ZedHit', sfx.hit_sound('infantry', 9.0, 4, 1)), ('WardenHit', sfx.hit_sound('infantry', 10.0, 11, 1)),
                             ('CacheSelect', sfx.select_sound('Fray', 'comms', 6, 1))):
                ref = os.path.join(d, 'ref.wav')
                sfx.synth.write_wav(ref, want, peak_db=-1.0 if ev.endswith('Hit') else -3.0)
                got = read(os.path.join(d, 'out', ev, f'{ev}_1.wav'))[3]
                self.assertTrue(np.array_equal(got, read(ref)[3]), ev)
            self.assertEqual(json.load(open(spath))['hit'], {'infantry': {'WardenHit': 11, 'ZedHit': 4}})  # a build without save leaves the table alone

    def test_the_committed_pack_has_a_hit_for_every_listed_object_and_a_select_for_every_listed_structure(self):
        events = {e['id'] for e in json.load(open(os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')))['events']}
        slots = self.committed()
        for cls, grp in slots['hit'].items():
            for ev in grp:
                self.assertIn(ev, events, (cls, ev))
        for fac, grp in slots['select'].items():
            for name in grp:
                self.assertIn(f'{name}Select', events, (fac, name))
        self.assertTrue({'CipherHit', 'WireHit'} <= events)


class RankUpSound(unittest.TestCase):
    """The promotion cards' sound (`UiRankUp`, generals P1, 2026-12-12): a pure synth recipe (synth.rank_up), registered as a special and committed in the pack."""

    EVENT = 'UiRankUp'

    def render(self, take=1):
        return sfx.SPECIALS[sfx.table()['specials'][self.EVENT]](np.random.default_rng(sum(map(ord, self.EVENT)) * 10 + take), take)

    def test_sfx_json_names_the_recipe_and_the_pack_holds_the_event(self):
        self.assertEqual(sfx.table()['specials'].get(self.EVENT), 'rank_up')
        events = {e['id']: e for e in json.load(open(os.path.join(sfx.ROOT, 'content/packs/u2050-audio/audio/events.json')))['events']}
        ev = events[self.EVENT]
        self.assertEqual(ev['type'], ['ui', 'player'])
        self.assertEqual(ev['limit'], 1)
        for f in ev['files']:
            self.assertTrue(os.path.exists(os.path.join(sfx.ROOT, 'content/packs/u2050-audio', f)), f)

    def test_the_call_rises_root_fourth_octave_and_is_short(self):
        for take in (1, 2, 3):
            x = self.render(take)
            root = synth.RANK_UP_ROOTS[take - 1]
            self.assertLess(length_s(x), 1.2, take)
            first, second, last = (HackSounds.dominant(x, 300, 3000, a, b) for a, b in ((0.04, 0.11), (0.13, 0.20), (0.25, 0.40)))
            self.assertAlmostEqual(first, root, delta=15)
            self.assertAlmostEqual(second, root * 4 / 3, delta=20)
            self.assertAlmostEqual(last, root * 2, delta=25)

    def test_takes_differ_and_a_render_is_repeatable(self):
        one, two = self.render(1), self.render(2)
        self.assertTrue(len(one) != len(two) or not np.allclose(one, two))
        self.assertTrue(np.array_equal(one, self.render(1)))
        self.assertGreater(float(np.abs(one).max()), 0.05)


if __name__ == '__main__':
    unittest.main()
