import { TestBed } from '@angular/core/testing';
import { IconeCategoria } from './icones-categoria';

describe('IconeCategoria', () => {
  function render(icone: string | null): HTMLElement {
    const fixture = TestBed.createComponent(IconeCategoria);
    fixture.componentRef.setInput('icone', icone);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('desenha o svg de um ícone conhecido', () => {
    const el = render('shopping-cart');
    expect(el.querySelector('svg')).not.toBeNull();
    expect(el.querySelector('[data-icone="shopping-cart"]')).not.toBeNull();
  });

  it('ícone desconhecido ou vazio cai no de tag e ainda desenha', () => {
    expect(render('nao-existe').querySelector('svg')).not.toBeNull();
    expect(render(null).querySelector('svg')).not.toBeNull();
  });
});
