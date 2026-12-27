#!/usr/bin/env python3
"""Versions par langue du site N-TURF (référencement Google, 06/12/2026).

Fabrique /sv/, /fi/, /no/, /da/ : une copie de chaque page publique de la liste PAGES,
avec <html lang="xx">, les textes fixes déjà traduits (mêmes dictionnaires i18n-xx.js que le site),
les liens internes gardés dans la langue, et les balises canonical + hreflang.
Les pages françaises (à la racine) reçoivent aussi les balises hreflang. Le sitemap.xml est refait.

À relancer après CHAQUE modification d'une page de la liste ou d'un fichier i18n-xx.js :
    python3 tools/langues.py
(le site, lui, ne change pas : mêmes scripts, mêmes API ; seule la langue est imposée par l'adresse)
"""
import os, re, sys, html
from playwright.sync_api import sync_playwright

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://n-turf.net'
LANGUES = ['sv', 'fi', 'no', 'da']           # le français reste à la racine
# '' = accueil. À garder identique à NT_PAGES_LANGUES dans site.js
PAGES = ['', 'acteurs', 'eleveurs', 'entraineurs', 'ecuries', 'hippodromes', 'fiche-hippodrome', 'concours',
         'inscription', 'rejoindre', 'ticket-du-jour', 'installer', 'contact', 'plan', 'confidentialite', 'metiers',
         # 20/12/2026 : tout Coulisses des Courses (Bruno : « que tout soit carré »)
         'chevaux', 'cheval', 'famille', 'etalons', 'etalon', 'croisement', 'engagements', 'ecoles', 'qualifications',
         'cheval-it', 'jockeys', 'pro', 'fiche-acteur', 'annonces', 'annonce', 'mentions-legales']
SANS_HREFLANG_TETE = {'fiche-hippodrome', 'cheval', 'etalon', 'pro', 'fiche-acteur', 'annonce', 'famille'}    # adresse avec ?id= : les correspondances sont dans le sitemap
FICHES_HIPPO = ['zonza', 'biguglia', 'prunelli', 'ajaccio']
DEBUT, FIN = '<!--seo-langues-->', '<!--/seo-langues-->'


def fichier(st):
    return os.path.join(RACINE, (st or 'index') + '.html')


def url(st, l='fr', q=''):
    return SITE + ('' if l == 'fr' else '/' + l) + '/' + st + q


def bloc(st, l):
    if st in SANS_HREFLANG_TETE:
        return ''
    lignes = ['<link rel="canonical" href="%s">' % url(st, l)]
    lignes += ['<link rel="alternate" hreflang="%s" href="%s">' % (x, url(st, x)) for x in ['fr'] + LANGUES]
    lignes.append('<link rel="alternate" hreflang="x-default" href="%s">' % url(st, 'fr'))
    return DEBUT + '\n' + '\n'.join(lignes) + '\n' + FIN + '\n'


def sans_bloc(s):
    s = re.sub(re.escape(DEBUT) + r'.*?' + re.escape(FIN) + r'\n?', '', s, flags=re.S)
    return re.sub(r'<link rel="canonical"[^>]*>\n?', '', s)


def avec_bloc(s, b):
    return s.replace('</head>', b + '</head>', 1) if b else s


def relier(s, l):
    """Liens internes vers les pages traduites → même langue."""
    def r(m):
        h = m.group(2)
        mm = re.match(r'^/([^?#]*)(.*)$', h)
        if not mm or h.startswith('//') or re.match(r'^/(sv|fi|no|da)(/|$)', h):
            return m.group(0)
        st = re.sub(r'\.html$', '', mm.group(1))
        st = '' if st == 'index' else st
        if st not in PAGES:
            return m.group(0)
        return m.group(1) + '/' + l + '/' + st + mm.group(2) + m.group(3)
    return re.sub(r'(<a\b[^>]*?\bhref=")(/[^"]*)(")', r, s)


def traduire(pw_page, src, l):
    """Traduit les textes fixes de la page avec i18n-xx.js (le même code que sur le site), scripts mis de côté."""
    gardes = []
    def garde(m):
        gardes.append(m.group(0)); return '<!--GARDE%d-->' % (len(gardes) - 1)
    inerte = re.sub(r'<script\b.*?</script>', garde, src, flags=re.S | re.I)
    titre = re.search(r'<title>(.*?)</title>', inerte, re.S)
    pw_page.set_content(inerte, wait_until='domcontentloaded')
    i18n = open(os.path.join(RACINE, 'i18n-%s.js' % l), encoding='utf-8').read()
    t = pw_page.evaluate("""([code, titre]) => {
        const d = document.createElement('div'); d.id = '__titre'; d.textContent = titre || ''; document.body.appendChild(d);
        (new Function(code))();
        const t = d.textContent; d.remove(); return t; }""", [i18n, html.unescape(titre.group(1)) if titre else ''])
    pw_page.wait_for_timeout(50)
    out = pw_page.evaluate("() => document.body.outerHTML")
    tete, reste = inerte.split('<body', 1)
    fin_body = reste[reste.rfind('</body>') + len('</body>'):]
    if titre:
        tete = tete.replace(titre.group(0), '<title>%s</title>' % html.escape(t, quote=False), 1)
    s = tete + out + fin_body
    s = re.sub(r'<!--GARDE(\d+)-->', lambda m: gardes[int(m.group(1))], s)
    return s


def sitemap():
    ancien = open(os.path.join(RACINE, 'sitemap.xml'), encoding='utf-8').read()
    locs = re.findall(r'<loc>(.*?)</loc>', ancien)
    lignes = ['<?xml version="1.0" encoding="UTF-8"?>',
              '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    def groupe(st, q=''):
        for l in ['fr'] + LANGUES:
            lignes.append('  <url><loc>%s</loc>' % html.escape(url(st, l, q)))
            for x in ['fr'] + LANGUES:
                lignes.append('    <xhtml:link rel="alternate" hreflang="%s" href="%s"/>' % (x, html.escape(url(st, x, q))))
            lignes.append('    <xhtml:link rel="alternate" hreflang="x-default" href="%s"/>' % html.escape(url(st, 'fr', q)))
            lignes.append('  </url>')
    for st in PAGES:
        if st == 'fiche-hippodrome':
            for i in FICHES_HIPPO:
                groupe(st, '?id=' + i)
        elif st in SANS_HREFLANG_TETE:
            continue   # page à ?id= : pas d'adresse nue dans le sitemap
        else:
            groupe(st)
    # adresses françaises seules (pages générées par le site : arrivées, journal…)
    deja = {url(st) for st in PAGES if st not in SANS_HREFLANG_TETE} | {url('fiche-hippodrome', 'fr', '?id=' + i) for i in FICHES_HIPPO}
    for u in locs:
        u2 = re.sub(r'\.html(?=$|\?)', '', u).replace('/index', '/')
        if u2 in deja or re.match(SITE + r'/(sv|fi|no|da)(/|$)', u2):
            continue
        lignes.append('  <url><loc>%s</loc></url>' % html.escape(u2))
    lignes.append('</urlset>')
    open(os.path.join(RACINE, 'sitemap.xml'), 'w', encoding='utf-8').write('\n'.join(lignes) + '\n')


def main():
    with sync_playwright() as p:
        nav = p.chromium.launch()
        pg = nav.new_page()
        pg.route('**/*', lambda r: r.abort())
        for st in PAGES:
            src = sans_bloc(open(fichier(st), encoding='utf-8').read())
            for l in LANGUES:
                s = traduire(pg, src, l)
                s = re.sub(r'<html lang="fr"', '<html lang="%s"' % l, s, count=1)
                s = relier(s, l)
                s = avec_bloc(s, bloc(st, l))
                d = os.path.join(RACINE, l)
                os.makedirs(d, exist_ok=True)
                open(os.path.join(d, (st or 'index') + '.html'), 'w', encoding='utf-8').write(s)
            open(fichier(st), 'w', encoding='utf-8').write(avec_bloc(src, bloc(st, 'fr')))
        nav.close()
    sitemap()
    print('ok :', len(PAGES), 'pages ×', len(LANGUES), 'langues')


if __name__ == '__main__':
    main()
