export interface NewColumnForm {
  name: string;
  data_type: string;
  array_dimensions: number;
  nullable: boolean;
  default: string;
  comment: string;
  primary_key: boolean;
  unique: boolean;
  simple_check: boolean;
  check_operator: string;
  check_value: string;
  foreign_key_table: string;
  foreign_key_column: string;
  foreign_key_schema: string;
}

export function defaultNewColumnForm(): NewColumnForm {
  return {
    name: "",
    data_type: "text",
    array_dimensions: 0,
    nullable: true,
    default: "",
    comment: "",
    primary_key: false,
    unique: false,
    simple_check: false,
    check_operator: ">",
    check_value: "",
    foreign_key_table: "",
    foreign_key_column: "id",
    foreign_key_schema: "",
  };
}
