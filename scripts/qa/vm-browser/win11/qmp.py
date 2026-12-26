#!/usr/bin/env python3
"""Tiny QMP client for the Windows test VM: screenshots, key presses, text, mouse clicks.

  qmp.py SOCK shot OUT.png
  qmp.py SOCK keys ret            # one chord or key, QMP qcodes joined by + (e.g. ctrl+alt+delete, alt+ret)
  qmp.py SOCK type "some text"    # US layout keys (guest layout decides the characters)
  qmp.py SOCK click X Y [button]  # absolute pixel position on the guest display
  qmp.py SOCK quit                # ask QEMU to exit (the caller still owns the PID)
"""
import json, socket, subprocess, sys, time, os, tempfile

CHARS = {' ': 'spc', '\n': 'ret', '\t': 'tab', '-': 'minus', '=': 'equal', '.': 'dot', ',': 'comma', '/': 'slash',
         ';': 'semicolon', "'": 'apostrophe', '[': 'bracket_left', ']': 'bracket_right', '\\': 'backslash', '`': 'grave_accent'}
SHIFT = {'_': 'minus', '+': 'equal', ':': 'semicolon', '"': 'apostrophe', '<': 'comma', '>': 'dot', '?': 'slash', '|': 'backslash',
         '{': 'bracket_left', '}': 'bracket_right', '~': 'grave_accent', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
         '^': '6', '&': '7', '*': '8', '(': '9', ')': '0'}


class Q:
    def __init__(self, path):
        self.s = socket.socket(socket.AF_UNIX)
        self.s.connect(path)
        self.f = self.s.makefile('rw')
        self.f.readline()
        self.cmd('qmp_capabilities')

    def cmd(self, name, **args):
        self.f.write(json.dumps({'execute': name, 'arguments': args}) + '\n')
        self.f.flush()
        while True:
            r = json.loads(self.f.readline())
            if 'return' in r or 'error' in r:
                return r

    def keys(self, chord):
        ks = [{'type': 'qcode', 'data': k} for k in chord.split('+')]
        self.cmd('send-key', keys=ks, **{'hold-time': 80})

    def type(self, text):
        for c in text:
            if c.isalpha() and c.isupper():
                self.keys('shift+' + c.lower())
            elif c in SHIFT:
                self.keys('shift+' + SHIFT[c])
            else:
                self.keys(CHARS.get(c, c))
            time.sleep(0.03)

    def click(self, x, y, button='left', w=None, h=None):
        # usb-tablet absolute axes are 0..32767; scale from guest pixels
        w, h = w or int(os.environ.get('GUEST_W', 800)), h or int(os.environ.get('GUEST_H', 600))  # ramfb default 800x600
        ax, ay = int(x * 32767 / w), int(y * 32767 / h)
        mv = [{'type': 'abs', 'data': {'axis': 'x', 'value': ax}}, {'type': 'abs', 'data': {'axis': 'y', 'value': ay}}]
        self.cmd('input-send-event', events=mv)
        for down in (True, False):
            self.cmd('input-send-event', events=[{'type': 'btn', 'data': {'button': button, 'down': down}}])
            time.sleep(0.06)


if __name__ == '__main__':
    sock, op, *a = sys.argv[1:]
    q = Q(sock)
    if op == 'shot':
        ppm = tempfile.mktemp(suffix='.ppm', dir='/tmp')
        q.cmd('screendump', filename=ppm)
        for _ in range(50):
            if os.path.exists(ppm) and os.path.getsize(ppm) > 100:
                break
            time.sleep(0.1)
        time.sleep(0.2)
        subprocess.run(['magick', ppm, a[0]], check=True)
        os.unlink(ppm)
    elif op == 'keys':
        q.keys(a[0])
    elif op == 'type':
        q.type(a[0])
    elif op == 'click':
        q.click(int(a[0]), int(a[1]), a[2] if len(a) > 2 else 'left')
    elif op == 'quit':
        q.cmd('quit')
