"""A corrected translation reaches an installed version only where the English text and its values are still the same."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import texts


class NewerTranslations(unittest.TestCase):
    def test_only_corrections_that_fit_the_released_version(self):
        with TemporaryDirectory() as folder:
            repo, public = Path(folder) / 'repo', Path(folder) / 'public'
            (repo / texts.ARB).mkdir(parents=True)

            def git(*args):
                subprocess.run(['git', '-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', *args],
                               check=True, capture_output=True)

            def save(code, **found):
                (repo / texts.ARB / f'app_{code}.arb').write_text(json.dumps({'@@locale': code, **found}, ensure_ascii=False))

            git('init', '-q')
            save('en', first='One', second='Two', slides='{n} slides', gone='Old')
            save('zh_TW', first='一', second='二', slides='{n} 張', gone='舊')
            save('zh', first='一')
            git('add', '.')
            git('commit', '-qm', 'released')
            git('tag', 'v0.4.38')  # This version does not ask.
            git('tag', 'v0.4.39')
            save('en', new='New', first='One', second='Two songs', slides='{n} slides')
            save('zh_TW', new='新', first='壹', second='兩首', slides='{count} 張投影片')
            save('ko', first='하나')
            self.assertEqual(list(texts.write(repo, public).values()), [1])
            found = list((public / 'texts').rglob('*.json'))
            self.assertEqual([path.name for path in found], ['zh-TW.json'])
            self.assertEqual(json.loads(found[0].read_text()), {'id': found[0].parent.name, 'texts': {'0': '壹'}})
            plural = '{n, plural, other{{n} 張投影片}}'
            save('zh_TW', first='一', slides=plural)
            texts.write(repo, public)
            self.assertEqual(json.loads(found[0].read_text())['texts'], {'2': plural})


if __name__ == '__main__':
    unittest.main()
