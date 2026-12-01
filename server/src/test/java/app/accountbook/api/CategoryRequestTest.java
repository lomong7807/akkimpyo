package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** 카테고리 추가 본문을 읽는 규칙 가운데 null 처리(#537). 스프링과 DB 없이 돈다. */
class CategoryRequestTest {

    private static final JsonMapper JSON = new JsonMapper();

    /** parentId는 null을 보내면 빠진 것과 같게 최상위로 받는다. openapi.json에 null 허용으로 적는 근거다. */
    @Test
    void parentId는_null이면_빠진_것과_같게_최상위다() {
        CategoryCommand nulled = command("{\"kind\":\"EXPENSE\",\"name\":\"식비\",\"parentId\":null}");
        CategoryCommand omitted = command("{\"kind\":\"EXPENSE\",\"name\":\"식비\"}");

        assertThat(nulled).isEqualTo(omitted).isEqualTo(new CategoryCommand("식비", CategoryKind.EXPENSE, null));
    }

    private static CategoryCommand command(String json) {
        return JSON.readValue(json, CategoryRequest.class).command();
    }
}
